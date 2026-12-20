"""One notification per completed export, with no media or job credentials."""
import base64
import os
import re
import requests
from cryptography.hazmat.primitives import serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid
from pywebpush import webpush


def public_key(path):
    if not path.exists():
        private=ec.generate_private_key(ec.SECP256R1())
        with open(path,'xb',opener=lambda p,f:os.open(p,f,0o600)) as target:
            target.write(private.private_bytes(ser.Encoding.PEM,ser.PrivateFormat.PKCS8,ser.NoEncryption()))
    key=ser.load_pem_private_key(path.read_bytes(),password=None)
    raw=key.public_key().public_bytes(ser.Encoding.X962,ser.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).decode().rstrip('=')


def validate(sub):
    if not re.fullmatch(r'https://(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/[A-Za-z0-9_:/?&=.%+-]+',sub['endpoint']):
        raise ValueError()
    for key in ('auth','p256dh'):
        if not re.fullmatch('[a-zA-Z0-9_-]{20,100}={0,2}',sub['keys'][key]):
            raise ValueError()


def send(path,sub):
    try:
        with requests.Session() as session:
            session.max_redirects=0
            # RFC 8292 permits an HTTPS contact URI, py-vapid defaults to mailto only.
            signer=Vapid.from_file(str(path))
            signer.conf["no-strict"]=True
            webpush(subscription_info=sub,data='ready',vapid_private_key=signer,
                    vapid_claims={'sub':'https://github.com/kisspeeker/skleyka'},
                    ttl=3600,timeout=12,requests_session=session)
    except Exception:
        print('Push delivery failed',flush=True)
