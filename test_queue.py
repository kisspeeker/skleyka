import json
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
import serve_park as server


class QueueTest(unittest.TestCase):
    def test_limits_and_cancellation(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(server,'OUTBOX',Path(temp)), patch.object(server.Job,'start',autospec=True) as start:
            def begin(speed):
                return server.api('/begin','',json.dumps(dict(size=2,speed=speed,cut=True)))
            try:
                a,b=[begin(v)[1]['token'] for v in (1,1.2)]
                self.assertEqual(begin(1)[0],429)
                server.api('/part',a,b'aa',0)
                c=begin(1.5)[1]['token']
                server.api('/part',b,b'bb',0)
                server.api('/part',c,b'cc',0)
                self.assertEqual(start.call_count,1)
                self.assertEqual(server.api('/status',b,b'')[1]['stage'],'В очереди')
                self.assertFalse(server.api('/status',c,b'')[1]['uploading'])
                server.api('/cancel',b,b'')
                self.assertEqual(start.call_count,1)
                server.api('/cancel',a,b'')
                self.assertEqual(start.call_count,2)
                self.assertEqual(server.current.token,c)
                self.assertEqual(server.current.options['speed'],1.5)
            finally:
                for job in list(server.jobs.values()):job.clear()
