"""WePrint Windows companion. Outbound HTTPS only; secrets protected by Windows DPAPI."""
import base64, ctypes as c, json, os, pathlib, secrets, sys, time, uuid
import urllib.request, urllib.error
BASE=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(BASE/'lib'))
from Crypto.PublicKey import RSA
from Crypto.Signature import pkcs1_15
from Crypto.Hash import SHA256
from hardware import Card, ReaderError

from station_config import validate_origin
STATE=BASE/'state.dpapi'
class Blob(c.Structure):
    _fields_=[('size',c.c_uint32),('data',c.POINTER(c.c_ubyte))]
crypt=c.WinDLL('crypt32.dll');kernel=c.WinDLL('kernel32.dll')
kernel.LocalFree.argtypes=[c.c_void_p];kernel.LocalFree.restype=c.c_void_p
crypt.CryptProtectData.argtypes=[c.POINTER(Blob),c.c_wchar_p,c.c_void_p,c.c_void_p,c.c_void_p,c.c_uint32,c.POINTER(Blob)]
crypt.CryptUnprotectData.argtypes=[c.POINTER(Blob),c.c_void_p,c.c_void_p,c.c_void_p,c.c_void_p,c.c_uint32,c.POINTER(Blob)]
def protect(data,decrypt=False):
    buffer=(c.c_ubyte*len(data)).from_buffer_copy(data);source=Blob(len(data),buffer);out=Blob()
    ok=crypt.CryptUnprotectData(c.byref(source),None,None,None,None,1,c.byref(out)) if decrypt else crypt.CryptProtectData(c.byref(source),'WePrint NFC',None,None,None,1,c.byref(out))
    if not ok:raise RuntimeError('Windows could not protect/read the station keys.')
    try:return c.string_at(out.data,out.size)
    finally:kernel.LocalFree(out.data)
def load():return json.loads(protect(STATE.read_bytes(),True))
def save(config):
    data=protect(json.dumps(config).encode());temp=STATE.with_suffix('.tmp');temp.write_bytes(data)
    if STATE.exists():STATE.with_suffix('.backup.dpapi').write_bytes(STATE.read_bytes())
    os.replace(temp,STATE)
def b64url(data):return base64.urlsafe_b64encode(data).decode().rstrip('=')
def registration(config):
    key=RSA.import_key(config['private_key'])
    return {'id':config['id'],'publicKey':{'kty':'RSA','n':b64url(key.n.to_bytes(key.size_in_bytes(),'big')),'e':'AQAB','alg':'RS256','ext':True}}
def bootstrap():
    origin=validate_origin(input('Store origin (local: http://127.0.0.1:8787): ').strip())
    # Read platform service credential from hidden stdin, never command arguments.
    if sys.stdin.isatty():
        import getpass
        token=getpass.getpass('NFC station credential: ')
    else:token=json.loads(sys.stdin.readline())['platform_token']
    config=load() if STATE.exists() else {'id':str(uuid.uuid4()),'private_key':RSA.generate(2048).export_key().decode(),'cards':{},'pending':None}
    if not token.strip():raise ValueError('A service credential is required.')
    if STATE.exists() and config.get('origin') != origin:
        raise ValueError('Use a new station folder for a different store. Existing keys were not changed.')
    config['origin']=origin
    config['platform_token']=token;save(config)
    (BASE/'Register-reader.json').write_text(json.dumps(registration(config)),encoding='utf-8')
    print('Station keys protected. Register-reader.json contains only the public registration information.')
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise RuntimeError('Site redirected the station. Service access needs attention.')
class RequestDeclined(RuntimeError):pass
def request(config,action,data,request_id=None):
    payload=json.dumps({'device':config['id'],'id':request_id or str(uuid.uuid4()),'ts':int(time.time()*1000),'action':action,'body':data},separators=(',',':'))
    signature=pkcs1_15.new(RSA.import_key(config['private_key'])).sign(SHA256.new(payload.encode()))
    raw=json.dumps({'payload':payload,'signature':base64.b64encode(signature).decode()}).encode()
    req=urllib.request.Request(validate_origin(config.get('origin',''))+'/api/nfc-device',data=raw,headers={'Content-Type':'application/json','OAI-Sites-Authorization':'Bearer '+config['platform_token']})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=12) as res:return json.load(res)
    except urllib.error.HTTPError as exc:
        try:message=json.loads(exc.read()).get('error','Server rejected the request.')
        except Exception:message='Site access unavailable (HTTP %s).'%exc.code
        if exc.code in (400,409,410):raise RequestDeclined(message)
        raise RuntimeError(message)
def status(message):
    (BASE/'status.txt').write_text(time.strftime('%Y-%m-%d %H:%M:%S')+' '+message,encoding='utf-8')
    print(message,flush=True)
def run():
    # A per-user mutex prevents two companions rewarding the same held card.
    kernel.CreateMutexW.argtypes=[c.c_void_p,c.c_int,c.c_wchar_p];kernel.CreateMutexW.restype=c.c_void_p
    mutex=kernel.CreateMutexW(None,False,'Local\\WePrintNFC-'+os.environ.get('USERNAME','counter'))
    if kernel.GetLastError()==183:raise RuntimeError('The WePrint reader is already running.')
    config=load();held=None;last_poll=0;job=None;enabled=False;reader_status='Connecting';failures=0
    status('WePrint reader starting. Keep this window open.')
    while True:
        try:
            if config.get('pending'):
                pending=config['pending']
                try:
                    result=request(config,pending['action'],pending['body'],pending['id'])
                    status(result.get('message',result.get('status','Completed')))
                except RequestDeclined as exc:
                    status(str(exc)+' Remove the card and retry, or request enrollment again.')
                config['pending']=None;save(config)
            if time.monotonic()-last_poll>2:
                reply=request(config,'poll',{'status':reader_status});job=reply.get('job');enabled=reply['enabled'];last_poll=time.monotonic()
            try:
                with Card() as card:
                    cid=card.card_id;reader_status='Reader connected'
                    if job:
                        if held==('job',job['id']):continue
                        try:
                            card.provision(config,lambda:save(config))
                            config['pending']={'id':str(uuid.uuid4()),'action':'enrolled','body':{'job':job['id'],'card':cid}}
                            status('Card secured. Completing enrollment…')
                        except Exception:
                            config['pending']={'id':str(uuid.uuid4()),'action':'enroll_error','body':{'job':job['id'],'message':'Card enrollment failed. Keep the card on the reader and retry. Check that it is blank or belongs to this station.'}}
                        held=('job',job['id']);save(config)
                        job=None
                    elif held is None or (isinstance(held,str) and held!=cid):
                        held=cid
                        if enabled:
                            info=config['cards'].get(cid)
                            if not info or not info.get('ready'):
                                reader_status='Unenrolled card. Enroll it from the member profile.';status(reader_status)
                            else:
                                card.authenticate(info['key'])
                                config['pending']={'id':str(uuid.uuid4()),'action':'tap','body':{'card':cid,'observedAt':int(time.time()*1000)}};save(config)
                        else:status('Reader ready. Rewards are paused in Program settings.')
            except ReaderError as exc:
                if exc.code in (0x8010000C,0x80100069):held=None;reader_status='Ready for a card'
                else:held=None;reader_status='Reader disconnected or unavailable'
            failures=0
        except KeyboardInterrupt:break
        except Exception as exc:
            failures+=1;reader_status='Connection or card error';status(str(exc));time.sleep(min(10,failures*2))
        time.sleep(.25)

if __name__=='__main__':
    if '--bootstrap' in sys.argv:bootstrap()
    elif '--check' in sys.argv:
        with Card() as card:
            cfg=load();info=cfg['cards'].get(card.card_id)
            if info and info.get('ready'):card.authenticate(info['key']);print('Enrolled card AES authentication passed.')
            else:print('Reader and card connected; enrollment required.')
    else:run()
