"""Windows PC/SC transport and DESFire AES application enrollment."""
import ctypes as c
import hashlib
import logging
import secrets
from desfire import DESFire, DESFireKey
from desfire.schemas import KeySettings
from desfire.enums import DESFireKeyType, DESFireKeySettings

logging.getLogger('desfire').disabled = True
logging.disable(logging.CRITICAL)  # Protocol diagnostics can contain secret keys.
APP = bytes.fromhex('575052')
DWORD, HANDLE = c.c_uint32, c.c_size_t
api = c.WinDLL('winscard.dll')
class PCI(c.Structure):
    _fields_=[('protocol',DWORD),('length',DWORD)]
api.SCardEstablishContext.argtypes=[DWORD,c.c_void_p,c.c_void_p,c.POINTER(HANDLE)]
api.SCardListReadersW.argtypes=[HANDLE,c.c_wchar_p,c.c_void_p,c.POINTER(DWORD)]
api.SCardConnectW.argtypes=[HANDLE,c.c_wchar_p,DWORD,DWORD,c.POINTER(HANDLE),c.POINTER(DWORD)]
api.SCardTransmit.argtypes=[HANDLE,c.POINTER(PCI),c.c_void_p,DWORD,c.c_void_p,c.c_void_p,c.POINTER(DWORD)]
api.SCardDisconnect.argtypes=[HANDLE,DWORD]
api.SCardReleaseContext.argtypes=[HANDLE]

class ReaderError(Exception):
    def __init__(self,code):
        self.code=code & 0xffffffff
        super().__init__('Reader error 0x%08X'%self.code)
def check(code):
    if code: raise ReaderError(code)

class Card:
    def __init__(self):
        self.context,self.card=HANDLE(),HANDLE()
        try:
            check(api.SCardEstablishContext(0,None,None,c.byref(self.context)))
            length=DWORD()
            check(api.SCardListReadersW(self.context,None,None,c.byref(length)))
            names=c.create_unicode_buffer(length.value)
            check(api.SCardListReadersW(self.context,None,names,c.byref(length)))
            self.reader=next((n for n in ''.join(names).split('\0') if 'ACR1552' in n and 'PICC' in n),None)
            if not self.reader: raise RuntimeError('ACR1552 reader is disconnected.')
            protocol=DWORD()
            check(api.SCardConnectW(self.context,self.reader,2,3,c.byref(self.card),c.byref(protocol)))
            self.pci=PCI(protocol.value,c.sizeof(PCI))
            uid=self.raw(bytes.fromhex('FFCA000000'))
            if uid[-2:]!=b'\x90\x00' or len(uid)<6: raise RuntimeError('Cannot identify this card.')
            self.card_id=hashlib.sha256(b'WePrint-DESFire-v1:'+uid[:-2]).hexdigest()
            self.df=DESFire(self)
        except Exception:
            self.close()
            raise
    def raw(self,data):
        send=(c.c_ubyte*len(data))(*data);recv=(c.c_ubyte*512)();length=DWORD(512)
        check(api.SCardTransmit(self.card,c.byref(self.pci),send,len(data),None,recv,c.byref(length)))
        return bytes(recv[:length.value])
    def transceive(self,data):
        # Library uses native frames. ACR1552 receives ISO-wrapped frames.
        wrapped=bytes([0x90,data[0],0,0]+([len(data)-1]+data[1:] if len(data)>1 else [])+[0])
        reply=self.raw(wrapped)
        if len(reply)<2 or reply[-2]!=0x91: raise RuntimeError('Unexpected card response.')
        return [reply[-1]]+list(reply[:-2])
    def authenticate(self,key):
        self.df.select_application(APP)
        settings=KeySettings(key_type=DESFireKeyType.DF_KEY_AES)
        self.df.authenticate(0,DESFireKey(settings,bytes.fromhex(key)))
    def provision(self,config,save):
        saved=config['cards'].get(self.card_id)
        if saved and saved.get('ready'):
            self.authenticate(saved['key'])
            return self.card_id
        self.df.select_application(0)
        version=self.df.get_card_version()
        apps=self.df.get_application_ids()
        exists=list(APP) in apps
        if exists and not saved:
            raise RuntimeError('This card already has a WePrint application from another installation. Use a blank card.')
        if not saved:
            config['cards'][self.card_id]={'key':secrets.token_hex(16),'ready':False}
            save()  # Persist protected key BEFORE any card mutation.
            saved=config['cards'][self.card_id]
        if not exists:
            root=self.df.get_key_setting()
            self.df.authenticate(0,DESFireKey(root,bytes(8)))
            settings=KeySettings(key_type=DESFireKeyType.DF_KEY_AES,settings=[DESFireKeySettings.KS_ALLOW_CHANGE_MK,DESFireKeySettings.KS_CONFIGURATION_CHANGEABLE])
            self.df.create_application(APP,settings,1)
        # Recover an interrupted key change by first trying our persisted key.
        try:
            self.authenticate(saved['key'])
        except Exception:
            self.df.select_application(APP)
            settings=KeySettings(key_type=DESFireKeyType.DF_KEY_AES)
            default=DESFireKey(settings,bytes(16))
            self.df.authenticate(0,default)
            self.df.change_key(0,default,DESFireKey(settings,bytes.fromhex(saved['key'])),1)
            self.authenticate(saved['key'])
        saved['ready']=True
        save()
        return self.card_id
    def close(self):
        if self.card.value: api.SCardDisconnect(self.card,0);self.card=HANDLE()
        if self.context.value: api.SCardReleaseContext(self.context);self.context=HANDLE()
    def __enter__(self):return self
    def __exit__(self,*args):self.close()
