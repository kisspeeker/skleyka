import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import serve_park as server

class RetentionTest(unittest.TestCase):
    def test_archive_until_manual_deletion(self):
        with tempfile.TemporaryDirectory() as root, patch.object(server,'OUTBOX',Path(root)):
            token='a'*64
            folder=server.result_dir(token)
            folder.mkdir()
            (folder/'meta.json').write_text('{"size":3}')
            (folder/'result.zip').write_bytes(b'zip')
            os.utime(folder,(1,1))
            server.expire()
            server.api('/clear',token,b'')
            self.assertEqual(server.api('/status',token,b'')[0],200)
            self.assertEqual(server.api('/result',token,b'0'),(200,b'zip'))
            self.assertEqual(server.api('/delete','b'*64,b'')[0],404)
            self.assertEqual(server.api('/delete',token,b'')[0],200)
            self.assertFalse(folder.exists())
