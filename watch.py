"""Relaunch the web server if it exits while the machine is awake."""
import signal
import subprocess
import time
from pathlib import Path

def supervise():
    stopping = False
    child = None

    def stop(*_):
        nonlocal stopping
        stopping = True
        if child and child.poll() is None:
            child.terminate()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    delay = 1
    while not stopping:
        started = time.monotonic()
        child = subprocess.Popen([str(Path(__file__).parent/'.venv'/'bin'/'python'), str(Path(__file__).with_name('serve_park.py'))])
        if stopping:
            child.terminate()
        child.wait()
        if stopping:
            break
        if time.monotonic()-started > 30:
            delay = 1
        time.sleep(delay)
        delay = min(delay*2, 30)

if __name__ == '__main__':
    supervise()
