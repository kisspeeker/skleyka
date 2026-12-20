"""Browser smoke test. Run from repo root with Playwright, Chromium and FFmpeg."""
import base64
import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

from playwright.sync_api import sync_playwright


def audio(path):
    return subprocess.check_output(['ffmpeg','-v','error','-i',path,'-map','0:a','-c','copy','-f','hash','-'])


def check(page, folder):
    src = folder / 'source.mp4'
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=blue:s=360x640:r=25:d=3',
                    '-f','lavfi','-i','sine=d=3','-c:v','libx264','-c:a','aac',src],check=True)
    data = io.BytesIO()
    files = {}
    video = src.read_bytes()
    srt = '1\n00:00:00,100 --> 00:00:02,900\nТест титров\nНемецкий язык\n'.encode()
    with zipfile.ZipFile(data,'w') as z:
        for name,body in [('preview.mp4',video),('captions.srt',srt),('clips/001.mp4',video),('review.txt',b'OK')]:
            z.writestr(name,body)
            files[name] = [data.tell()-len(body),data.tell()]
    page.goto('http://localhost:3293')
    page.evaluate("""async ([data,files])=>{
      const archive=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]);
      const meta={files,lengths:[3],spans:[[0,3]],original:3,duration:3,count:1,peaks:[10]};
      await storeResult('put',1,{archive,meta});await library()
    }""",[base64.b64encode(data.getvalue()).decode(),files])
    page.locator('#saved button').first.click()
    for box in ['lines','block']:
        page.select_option('#design','template')
        page.select_option('#preset',box)
        page.click('#previewTitles')
        page.click('#bake')
        page.get_by_text('Оформление готово').wait_for()
        with page.expect_download() as download:
            page.click('#zip')
        styled = folder / (box+'.mp4')
        with zipfile.ZipFile(download.value.path()) as z:
            assert z.testzip() is None and z.read('clips/001.mp4') == video
            assert z.read('captions.srt') == srt
            styled.write_bytes(z.read('preview.mp4'))
        assert audio(src) == audio(styled)
        page.select_option('#design','reference')
        page.set_input_files('#reference',styled)
        page.get_by_text('Совпадений',exact=False).wait_for()
        assert page.input_value('#box') == box
        page.set_input_files('#reference',src)
        page.get_by_text('Устойчивый стиль не найден',exact=False).wait_for()
        assert page.input_value('#box') == box
    page.reload()
    page.locator('#saved button').first.click()
    page.wait_for_selector('#bake:enabled')
    assert page.input_value('#design') == 'reference'
    page.select_option('#design','off')
    assert page.is_visible('#zip')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        root = Path(tmp)
        for name in ['serve_park.py','notifications.py','capcloud.py']:
            shutil.copy(name,root)
        shutil.copytree('web',root/'web')
        server = subprocess.Popen([os.getenv('SERVER_PYTHON',sys.executable),'serve_park.py'],cwd=root,env=dict(os.environ,PORT='3293',HOST='127.0.0.1'))
        try:
            browser = p.chromium.launch(executable_path=shutil.which('chromium'))
            check(browser.new_page(viewport={'width':390,'height':780}),root)
        finally:
            server.terminate()
            server.wait()
