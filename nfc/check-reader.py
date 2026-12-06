"""Read-only Windows PC/SC reader and DESFire version diagnostic. No card writes."""
import ctypes as c
import json

api = c.WinDLL('winscard.dll')
DWORD = c.c_uint32
HANDLE = c.c_size_t
class PCI(c.Structure):
    _fields_ = [('protocol', DWORD), ('length', DWORD)]

api.SCardEstablishContext.argtypes = [DWORD,c.c_void_p,c.c_void_p,c.POINTER(HANDLE)]
api.SCardListReadersW.argtypes = [HANDLE,c.c_wchar_p,c.c_void_p,c.POINTER(DWORD)]
api.SCardConnectW.argtypes = [HANDLE,c.c_wchar_p,DWORD,DWORD,c.POINTER(HANDLE),c.POINTER(DWORD)]
api.SCardTransmit.argtypes = [HANDLE,c.POINTER(PCI),c.c_void_p,DWORD,c.c_void_p,c.c_void_p,c.POINTER(DWORD)]
api.SCardDisconnect.argtypes = [HANDLE,DWORD]
api.SCardReleaseContext.argtypes = [HANDLE]

def check(code):
    if code:
        raise RuntimeError('PC/SC error 0x%08X' % (code & 0xffffffff))

context, card = HANDLE(), HANDLE()
try:
    check(api.SCardEstablishContext(0,None,None,c.byref(context)))
    size=DWORD()
    check(api.SCardListReadersW(context,None,None,c.byref(size)))
    names=c.create_unicode_buffer(size.value)
    check(api.SCardListReadersW(context,None,names,c.byref(size)))
    readers=''.join(names).rstrip('\0').split('\0')
    print(json.dumps({'readers':readers}))
    reader=next((r for r in readers if 'ACR1552' in r and 'PICC' in r),None)
    if not reader:
        raise RuntimeError('ACR1552 contactless reader not found.')
    protocol=DWORD()
    check(api.SCardConnectW(context,reader,2,3,c.byref(card),c.byref(protocol)))
    pci=PCI(protocol.value,c.sizeof(PCI))
    def transmit(command):
        send=(c.c_ubyte*len(command))(*command)
        receive=(c.c_ubyte*256)()
        length=DWORD(256)
        check(api.SCardTransmit(card,c.byref(pci),send,len(command),None,receive,c.byref(length)))
        return bytes(receive[:length.value])
    # DESFire GetVersion plus its two continuation frames. Do not print the
    # third frame, which includes the card's unique production identifier.
    first=transmit(bytes.fromhex('9060000000'))
    second=transmit(bytes.fromhex('90AF000000')) if first[-2:]==b'\x91\xaf' else b''
    third=transmit(bytes.fromhex('90AF000000')) if second[-2:]==b'\x91\xaf' else b''
    print(json.dumps({'reader':reader,'hardware_version':first.hex(),
                      'software_version':second.hex(),'completed':third[-2:]==b'\x91\x00',
                      'read_only':True}))
except Exception as error:
    print(json.dumps({'error':str(error),'hint':'Keep one card on the reader and rerun.'}))
    raise SystemExit(1)
finally:
    if card.value: api.SCardDisconnect(card,0)
    if context.value: api.SCardReleaseContext(context)
