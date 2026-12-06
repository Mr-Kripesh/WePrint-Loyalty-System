from urllib.parse import urlsplit

def validate_origin(value):
    if value.rstrip('/') == 'http://127.0.0.1:8787':
        return 'http://127.0.0.1:8787'
    parts=urlsplit(value)
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment or parts.path not in ('', '/'):
        raise ValueError('Use only the store HTTPS origin, for example https://your-store.example.com')
    return value.rstrip('/')
