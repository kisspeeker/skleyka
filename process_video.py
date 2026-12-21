"""Single-use worker. The server supplies a private working directory."""
import json, sys, zipfile
from pathlib import Path
from fractions import Fraction
import edit as e

base = Path.cwd()
src = base / "source.mov"
options = json.loads(sys.argv[1])
english = options.get("uiLanguage") == "en"

def stage(message, engine=None):
    print(f"{message}\t{engine}" if engine else message, flush=True)

# Only the uploaded file needs a forced demuxer. Generated clips and the
# internally built concat list retain the standard CLI editing pipeline.
_run = e.run
def media_run(*args, **kwargs):
    args = list(args)
    if src in args:
        pos = args.index(src) - int(args[0] == "ffmpeg")
        args[pos:pos] = ["-protocol_whitelist","file","-f","mov",
                         "-enable_drefs","0","-use_absolute_path","0"]
    if "libx264" in args:
        args[-1:-1] = ["-preset","veryfast","-threads","2"]
    return _run(*args, **kwargs)
e.run = media_run

def stop(message):
    stage("!" + message)
    sys.exit(2)

stage("Проверяем видео")
try:
    v,a,d = e.probe(src)
    fps = Fraction(v["avg_frame_rate"]).limit_denominator(1001)
except (SystemExit, Exception):
    stop("Нужен исправный MP4 или MOV со звуком")
if not (0 < d < float("inf") and fps > 0
        and min(e.info(v)) >= 2 and all(x%2==0 for x in e.info(v))):
    stop("Проверьте длительность, частоту кадров и чётность размеров кадра")
if v.get('color_transfer') in ('smpte2084','arib-std-b67'):
    stop("Для сохранения цвета экспортируйте HDR-видео в SDR и повторите")
clean = None
if options['denoise']:
    stage("Подготавливаем звук", "FFmpeg")
    raw = base/'voice.wav'
    dest = base/'clean'
    dest.mkdir()
    clean = base/'clean.wav'
    # Give the model context across boundaries, then concatenate exactly
    # the required number of cleaned samples. Keep one stream for all cuts.
    pcm = base/'clean.pcm'
    try:
        total = round(d*48000)
        window = e.WINDOW*3
        with pcm.open('wb') as output:
            for start in range(0,total,window):
                stage(f"Убираем фоновый шум · {start*100//total}%", "DeepFilterNet")
                end = min(total,start+window)
                lo = max(0,start-48000)
                hi = min(total,end+48000)
                e.ff('-ss',lo/48000,'-i',src,'-map','0:a:0',
                     '-af','aresample=48000:async=1:first_pts=0,apad',
                     '-t',(hi-lo)/48000+.15,'-ar',48000,'-ac',1,'-c:a','pcm_s16le',raw)
                e.run(e.ROOT/'bin/deep-filter','-D','-a',options['strength'],'-o',dest,raw)
                raw.unlink()
                filtered = dest/raw.name
                e.ff('-i',filtered,'-af',f'apad,atrim=start_sample={start-lo}:end_sample={end-lo}',
                     '-ar',48000,'-ac',1,'-f','s16le','-',stdout=output)
                filtered.unlink()
        if pcm.stat().st_size!=2*total:
            raise OSError()
        e.ff('-f','s16le','-ar',48000,'-ac',1,'-i',pcm,'-c:a','copy','-rf64','auto',clean)
        pcm.unlink()
    except (OSError,e.subprocess.CalledProcessError):
        stop("Не удалось очистить звук · Отключите шумоподавление и повторите")
speed = options['speed']
spans = [(0,d)]
notes = []
model = None
before = []
language = options.get('language') or None
force_mixed = language == 'ru-de'
if force_mixed:
    language = 'ru'
detected = None
stage("Читаем аудиодорожку", "FFmpeg")
x = e.mapped_audio(clean or src,base/'source.pcm',d)
stage("Находим речь", "Silero VAD")
speech = list(e.speech_intervals(x))
if speech:
    stage("Распознаём слова", "Whisper Small")
    model = e.WhisperModel(str(e.ROOT/'work/model'), device='cpu', compute_type='int8',
                           cpu_threads=2, local_files_only=True)
    before, detected = e.transcribe(model,x,language,
        progress=lambda percent:stage(f"Распознаём слова · {percent}%", "Whisper Small"))
    if not any(w.probability>.45 and w.start<b and w.end>a for w in before for a,b in speech):
        model = None
if not model and options['cut']:
    stop("Речь не найдена · Для монтажа без речи отключите сокращение пауз")

def cuts(pre,post):
    # Word timestamps can cover silence. In tight mode use VAD for timing,
    # refining boundaries in quiet recordings by looking at 10 ms windows.
    frame=e.RATE//100
    audible=e.np.zeros((len(x)+frame-1)//frame,dtype=bool)
    for offset in range(0,len(x),e.WINDOW):
        block=x[offset:offset+e.WINDOW]
        frames=e.np.pad(block,(0,-len(block)%frame)).reshape(-1,frame)
        audible[offset//frame:offset//frame+len(frames)]=e.np.mean(frames**2,axis=1)>1e-5
    intervals=[]
    for start,end in speech:
        lo,hi=round(start*100),round(end*100)
        nearby=audible[max(0,lo-20):hi+20]
        if len(nearby) and nearby.mean()<.92:
            hits=e.np.flatnonzero(audible[lo:hi])+lo
            if len(hits):
                left,right=int(hits[0]),int(hits[-1])+1
                while left>max(0,lo-20) and audible[left-1]: left-=1
                while right<min(len(audible),hi+20) and audible[right]: right+=1
                start,end=left/100,min(d,right/100)
        intervals.append((start,end))
    result = []
    for s,t in sorted(intervals):
        if not result or s-result[-1][1]>max(options['pause'],pre+post):
            result.append([s,t])
        else:
            result[-1][1]=max(result[-1][1],t)
    return e.pad_spans(result, d, speed, pre, post)

if options['cut']:
    # The control targets the gap on the output timeline. Keep the original
    # 7:8 split, leaving slightly more room for the ending of the word.
    padding = options['keep'] * speed
    pre = padding * 7 / 15
    post = padding - pre
    spans = cuts(pre,post)
del x
(base/'source.pcm').unlink()
if not spans:
    stop("Не найдены фрагменты для монтажа")
folder = base / 'render'
(folder/'clips').mkdir(parents=True)
sound = clean
if options['level']:
    stage("Выравниваем громкость", "FFmpeg")
    sound = base/'leveled.wav'
    # One gain envelope for the full recording. Keep detection independent
    # of gain. Couple stereo channels and leave headroom for AAC.
    factor = 10 ** (options['gain']/20)
    filters = ('aresample=48000:async=1:first_pts=0,'
               f'dynaudnorm=f=150:g=7:p=0.84:m={factor}:r=0.16:b=1:t=0.004:n=1,'
               'alimiter=limit=0.84:level=false:latency=true,apad')
    try:
        e.ff('-i',clean or src,'-map','0:a:0','-af',filters,'-t',d,
             '-ar',48000,'-ac',1 if clean or a.get('channels')==1 else 2,
             '-c:a','pcm_s24le','-rf64','auto',sound)
    except e.subprocess.CalledProcessError:
        stop("Не удалось выровнять громкость")
stage("Собираем клипы", "FFmpeg")
copied = False
if (speed == 1 and spans == [(0,d)] and v['codec_name'] in ('h264','hevc')
        and (sound or a['codec_name']=='aac')):
    try:
        preview,length,lengths = e.copy_full_video(src,folder,d,sound)
        copied = True
    except (e.subprocess.CalledProcessError, RuntimeError, KeyError, ValueError):
        (folder/'preview.mp4').unlink(missing_ok=True)
if not copied:
    preview,length,lengths = e.render(src,folder,spans,speed,fps,sound)
if options['level']: sound.unlink()
src.unlink()
if clean: clean.unlink()
audio = e.mapped_audio(preview,base/'preview.pcm',length)
if model:
    stage("Сверяем речь после монтажа", "Whisper Small")
    hints = e.german_hints(before, force_mixed) if force_mixed or language is None else None
    after, detected = e.transcribe(model,audio,language,hints,
        progress=lambda percent:stage(f"Сверяем речь · {percent}%", "Whisper Small"))
    mixed = force_mixed or (language is None and (bool(hints) or e.german_context(after)))
    if after:
        e.captions(after,length,folder/'captions.srt',audio,e.np.cumsum(lengths)[:-1],mixed=mixed)
    for w in e.missing(before,after):
        notes.append(f"Check {w.word.strip()} at {w.start:.2f} s" if english else
                     f"Проверить слово {w.word.strip()} на {w.start:.2f} с")
if not (folder/'captions.srt').exists():
    notes.append("No subtitles detected" if english else "Нет распознанных субтитров")
stage("Готовим архив")
if english:
    review = [f"{d:.2f} → {length:.2f} s, speed {speed:g}×",
              'Video copied without re-encoding' if copied else 'H.264 video · CRF 14']
    if options['level']: review.append(f"Volume normalization · up to +{options['gain']} dB")
    if clean: review.append(f"DeepFilterNet · up to {options['strength']} dB · mono")
    if options['cut']:
        review.append(f"Pause threshold {options['pause']} s, keep {options['keep']} s\nLead-in up to 0.2 s, tail up to 0.4 s")
    review.append("Source video intervals in seconds")
else:
    summary = f"{d:.2f} → {length:.2f} с, скорость {speed:g}×"
    review = [summary, 'Видео без перекодирования' if copied else 'Видео H.264 · CRF 14']
    if options['level']: review.append(f"Выравнивание громкости · до +{options['gain']} дБ")
    if clean: review.append(f"DeepFilterNet · до {options['strength']} дБ · моно")
    if options['cut']:
        review.append(f"Между фразами · порог {options['pause']} с, оставить {options['keep']} с\nНачало до 0,2 с, конец до 0,4 с")

    review.append("Интервалы исходного видео в секундах")
review += [f"{i:03d}   {s:.3f} – {t:.3f}" for i,(s,t) in enumerate(spans,1)]
review += list(dict.fromkeys(notes))
(folder/'review.txt').write_text('\n'.join(review),encoding="utf8")
files = [preview, folder/'review.txt']
if (folder/'captions.srt').exists(): files.append(folder/'captions.srt')
files.extend(sorted((folder/'clips').glob('*.mp4')))
width,height=e.info(v)
meta = dict(width=width,height=height,fps=float(fps),language=detected,duration=round(length,2),original=d,count=len(spans),
            check=bool(notes),files={},
            spans=[[float(a),float(b)] for a,b in spans],
            lengths=lengths,noise=options['denoise'])
# Fixed-size summary of peak levels for a clickable timeline in the browser.
peaks = e.np.array([e.np.max(e.np.abs(chunk),initial=0)
                    for chunk in e.np.array_split(audio,480)])
meta['peaks'] = e.np.rint(100*e.np.sqrt(peaks/max(float(peaks.max()),1e-7))).astype(int).tolist()
del audio
(base/'preview.pcm').unlink()
with zipfile.ZipFile('result.zip','w',compression=zipfile.ZIP_STORED) as archive:
    for f in files:
        name = f.relative_to(folder).as_posix()
        archive.write(f,name)
        if name in ('preview.mp4','captions.srt'):
            meta['files'][name] = [archive.fp.tell()-f.stat().st_size, archive.fp.tell()]
        f.unlink()
meta['size']=Path('result.zip').stat().st_size
Path('meta.json').write_text(json.dumps(meta))
