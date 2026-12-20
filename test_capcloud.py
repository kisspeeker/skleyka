import json
import os
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs

import capcloud as cc


class CloudTest(unittest.TestCase):
    def tearDown(self):
        for j in cc.jobs.values():
            j['expires']=0
        cc.expire()

    @patch.dict(os.environ, CAPCUT_LOOPBACK='1')
    @patch.object(cc, 'post', side_effect=[{'client_id':'app'}, {'access_token':'private'}])
    def test_pairing(self, post):
        login=cc.start('https://phone.example')
        key=login['key']
        def send(route, data=b'', offset=0):
            return cc.handle('/capcut/'+route,key,data,'',offset)
        self.assertEqual(send('part',b'early')[0],400)
        auth=cc.callback(login['laptop'].split(cc.LOCAL)[1])
        state=parse_qs(urlsplit(auth).query)['state'][0]
        callback='/capcut/callback?code=sample&state='+state
        page=cc.callback(callback)
        self.assertIsNone(cc.callback(callback))
        status=send('status')[1]
        self.assertFalse(status['ready'])
        self.assertNotIn('private',json.dumps(status))
        self.assertEqual(send('pair',page.split()[2].encode())[0],200)
        self.assertTrue(send('status')[1]['ready'])
        self.assertEqual(send('part',b'clip')[0],200)
        self.assertEqual(send('part',b'duplicate')[0],400)
        folder=cc.jobs[key]['tmp'].name
        cc.jobs[key]['expires']=0
        cc.expire()
        self.assertFalse(os.path.exists(folder))
