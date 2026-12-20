import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
import notifications as push

class PushTest(unittest.TestCase):
    def test_endpoint(self):
        with self.assertRaises(ValueError):
            push.validate({'endpoint':'https://web.push.apple.com.example.org/x'})

    @patch('requests.Session.post')
    def test_delivery(self,post):
        post.return_value.status_code=201
        with tempfile.TemporaryDirectory() as folder:
            key=Path(folder)/'key'
            client=push.public_key(Path(folder)/'client')
            self.assertEqual(push.public_key(key),push.public_key(key))
            sub=dict(endpoint='https://web.push.apple.com/QWERTY',
                     keys=dict(auth='AAAAAAAAAAAAAAAAAAAAAA',p256dh=client))
            push.validate(sub)
            push.send(key,sub)
            post.assert_called_once()
            self.assertIn('authorization', {k.lower() for k in post.call_args.kwargs['headers']})
