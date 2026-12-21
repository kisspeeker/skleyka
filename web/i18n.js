'use strict';
const translations={
  'Склейка':'SQLEYQA',
  'Склейка · Черновой монтаж':'SQLEYQA · Rough cut',
  'Склейка — на главную':'SQLEYQA home',
  'На главную':'Home',
  'Ссылки и язык':'Links and language',
  'Донаты пока недоступны':'Donations coming soon',
  'Новый монтаж':'New edit',
  'Выбрать видео':'Choose video',
  'или перетащить файл сюда':'or drop a file here',
  'MP4 или MOV':'MP4 or MOV',
  'Перемотка по исходнику · Серым показаны вырезанные участки':'Seek in the source video · Removed sections are grey',
  'Предыдущий клип':'Previous clip',
  'Следующий клип':'Next clip',
  'В монтаже':'Kept',
  'Вырезано':'Removed',
  'Заменить':'Replace',
  'Настройки':'Settings',
  'Скорость':'Speed',
  'Сбросить — Скорость':'Reset speed',
  'Вернуть исходное значение':'Restore default',
  'Сброс':'Reset',
  'Язык речи':'Spoken language',
  'Авто':'Auto',
  'Русский':'Russian',
  'Немецкий':'German',
  'Дополнительно':'Advanced',
  'Немецкие вставки':'Include German phrases',
  'Сократить паузы':'Shorten pauses',
  'Мин. длительность, с':'Minimum duration, s',
  'Сбросить — Мин. длительность':'Reset minimum duration',
  'Обрезать до, с':'Shorten to, s',
  'Сбросить — Обрезать до':'Reset remaining pause',
  'Выровнять громкость':'Normalize volume',
  'Макс. усиление, дБ':'Max gain, dB',
  'Максимальное усиление':'Maximum gain',
  'Сбросить — Макс. усиление':'Reset maximum gain',
  'Шумоподавление':'Reduce noise',
  'Снижение шума, дБ':'Noise reduction, dB',
  'Сбросить — Снижение шума':'Reset noise reduction',
  'Звук станет моно':'Audio will be mono',
  'Сбросить настройки':'Reset settings',
  'Смонтировать':'Create edit',
  'Монтаж готов':'Your edit is ready',
  'Скачать клипы':'Download clips',
  'Открыть в CapCut':'Open in CapCut',
  'Скачать субтитры':'Download subtitles',
  'Скачать архив ZIP':'Download ZIP',
  'Монтаж':'Edited video',
  'Исходник':'Original video',
  'Свернуть':'Show less',
  'Все':'Show all',
  'Хранение до':'Stored until',
  'Открыть монтаж и сбросить выбранное видео?':'Open this edit and discard the selected video?',
  'Удалить':'Delete',
  'Удалить монтаж с устройства и сервера?':'Delete this edit from your device and the server?',
  'Удалить монтаж с устройства?':'Delete this edit from your device?',
  'Не удалось удалить монтаж с сервера':'Could not delete the edit from the server',
  'Поддерживаются MP4 и MOV':'Choose an MP4 or MOV file',
  'Субтитры':'Subtitles',
  'Не закрывайте приложение во время загрузки':'Keep the app open during upload',
  'Не удалось сохранить доступ к монтажу — не закрывайте приложение':'Could not save access to this edit · Keep the app open',
  'Отменить':'Cancel',
  'Продолжить':'Resume',
  'Ожидание загрузки':'Waiting to upload',
  'Проверяем монтаж':'Checking edit',
  'Отменяем':'Cancelling',
  'Не удалось отменить':'Could not cancel',
  'Задание больше недоступно · Выберите ролик заново':'Edit no longer available · Select the video again',
  'Проверьте параметры монтажа':'Check your edit settings',
  'Сервер отклонил загрузку · Проверьте размер запроса':'Upload rejected · Check the file size',
  'Восстанавливаем связь':'Reconnecting',
  'Загрузка':'Uploading',
  'Загрузка прервалась':'Upload interrupted',
  'Ожидание завершения загрузки':'Waiting for upload to finish',
  'Скачиваем монтаж':'Downloading edit',
  'Нет места в браузере':'Browser storage full',
  'Открыть':'Open',
  'Связь прервалась':'Connection lost',
  'Не удалось загрузить видео':'Could not upload video',
  'Убрать':'Dismiss',
  'Локальное хранилище недоступно':'Local storage unavailable',
  'Сбросить выбранное видео?':'Discard the selected video?',
  'Возможно, нужен повторный вход · Открыть стенд?':'You may need to sign in again · Open the site?',
  'Нет подключения к сети':'You are offline',
  'Стенд не ответил за 15 секунд':'Server did not respond within 15 seconds',
  'Не удалось связаться со стендом':'Could not reach the server',
  'Не удалось запустить монтаж':'Could not start editing',
  'Загружаем видео':'Uploading video',
  'Подготовка':'Preparing',
  'Монтаж не завершён · Проверьте формат или выберите более короткий ролик':'Edit failed · Check the format or choose a shorter video',
  'Недостаточно свободного места для монтажа на сервере':'Not enough server space to process the video',
  'На сервере недостаточно места для загрузки видео':'Not enough server space for the upload',
  'Срок хранения истёк':'Edit expired',
  'Соединение прервано · Выберите файл заново':'Connection lost · Select the file again',
  'Позиция загрузки изменилась':'Upload position changed',
  'Закончилось место для загрузки видео':'Upload storage full',
  'В очереди':'Queued',
  'Не удалось записать файл · Проверьте свободное место на сервере':'Could not save file · Check server storage',
  'Проверяем видео':'Checking video',
  'Нужен исправный MP4 или MOV со звуком':'Choose a valid MP4 or MOV with audio',
  'Проверьте длительность, частоту кадров и чётность размеров кадра':'Check the duration and frame rate · Width and height must be even',
  'Для сохранения цвета экспортируйте HDR-видео в SDR и повторите':'To preserve colors, export your HDR video in SDR and try again',
  'Подготавливаем звук':'Preparing audio',
  'Убираем фоновый шум':'Removing background noise',
  'Не удалось очистить звук · Отключите шумоподавление и повторите':'Could not clean audio · Disable noise reduction and try again',
  'Читаем аудиодорожку':'Reading audio',
  'Находим речь':'Detecting speech',
  'Распознаём слова':'Transcribing speech',
  'Речь не найдена · Для монтажа без речи отключите сокращение пауз':'No speech detected · Turn off pause shortening to continue',
  'Не найдены фрагменты для монтажа':'No clips found',
  'Выравниваем громкость':'Normalizing volume',
  'Не удалось выровнять громкость':'Could not normalize volume',
  'Собираем клипы':'Assembling clips',
  'Сверяем речь после монтажа':'Checking the edited audio',
  'Сверяем речь':'Checking speech',
  'Готовим архив':'Preparing ZIP',
  'Не удалось определить параметры видео':'Could not read video properties',
  'Клипы доступны в архиве ZIP':'Clips are available in the ZIP',
  'Не удалось передать клипы вместе':'Could not share all clips together',
  'Отправить смонтированное видео и субтитры в CapCut? Видео будет доступно всем, у кого есть ссылка на него':'Send the edited video and subtitles to CapCut? Anyone with the link will be able to view the video',
  'Подключаем CapCut…':'Connecting to CapCut…',
  'Ошибка CapCut':'CapCut error',
  'Для входа откройте на ноутбуке со Склейкой личную ссылку на 10 минут — ':'Open this private link on the laptop running SQLEYQA within 10 minutes — ',
  'После входа вернитесь сюда · ':'Return here after signing in · ',
  'Войти в CapCut':'Sign in to CapCut',
  'Введите код со страницы входа на ноутбуке':'Enter the code from the sign-in page on your laptop',
  'Вход отменён':'Sign-in cancelled',
  'Подготовка видео':'Preparing video',
  'Проект сохранён в CapCut Web':'Project saved in CapCut Web',
  'Проверьте проекты в CapCut перед повтором · ':'Check your CapCut projects before retrying · ',
  'Получаем разрешение CapCut':'Authorizing CapCut',
  'Отправляем видео в CapCut':'Sending video to CapCut',
  'Сохраняем проект':'Saving project',
  'Ожидаем вход в CapCut':'Waiting for CapCut sign-in',
  'Не удалось войти в CapCut':'Could not sign in to CapCut',
  'Неверный код · Начните экспорт заново':'Invalid code · Restart export',
  'Подготавливаем загрузку':'Preparing upload',
  'CapCut отклонил адрес этого стенда · Для входа нужен локальный стенд на ноутбуке':'CapCut rejected this address · Sign in from a local installation on your laptop',
  'Сбой подключения к CapCut · Проверьте доступ и свободное место':'CapCut connection failed · Check access and free space'
};

const localeKey='skleyka.uiLanguage';
let english=false;
try{english=localStorage.getItem(localeKey)==='en'}catch{}
const uiLanguage=()=>english?'en':'ru';
const decimal=()=>english?'.':',';
function t(message){
  if(!english||!message)return message;
  if(Object.hasOwn(translations,message))return translations[message];
  const retry='Проверьте проекты в CapCut перед повтором · ';
  if(message.startsWith(retry))return translations[retry]+t(message.slice(retry.length));
  const progress=message.match(/^(.+?)( (?:· )?\d+%)$/);
  if(progress)return t(progress[1])+progress[2];
  const failure=message.match(/^Сбой на этапе «(.+)»/);
  if(failure)return 'Failed at “'+t(failure[1])+'” · Check CapCut before retrying';
  return message;
}

// Bind only initial UI copy. Never translate uploaded filenames or subtitle text.
const labels=[];
const walker=document.createTreeWalker(document,NodeFilter.SHOW_TEXT);
while(walker.nextNode()){
  const node=walker.currentNode,ru=node.data,key=ru.trim().replaceAll('\u00a0',' ');
  if(Object.hasOwn(translations,key))labels.push(()=>{node.data=english?ru.replace(ru.trim(),translations[key]):ru});
}
for(const attr of ['title','aria-label','content']){
  for(const el of document.querySelectorAll('['+attr+']')){
    const ru=el.getAttribute(attr);
    if(Object.hasOwn(translations,ru))labels.push(()=>el.setAttribute(attr,t(ru)));
  }
}
function label(el,source){
  el.dataset.label=source;
  el.textContent=t(source);
}
function renderLanguage(){
  document.documentElement.lang=uiLanguage();
  for(const render of labels)render();
  const toggle=document.getElementById('uiLang');
  toggle.textContent=english?'RU':'EN';
  toggle.title=english?'Переключить на русский':'Switch to English';
  toggle.setAttribute('aria-label',toggle.title);
  document.querySelector('link[rel=manifest]').href=english?'/en.webmanifest?v=3':'/manifest.webmanifest?v=3';
  for(const el of document.querySelectorAll('[data-label]'))el.textContent=t(el.dataset.label);
}
renderLanguage();
function syncLocale(){
  navigator.serviceWorker?.controller?.postMessage({type:'LANGUAGE',lang:uiLanguage()});
}
navigator.serviceWorker?.addEventListener('controllerchange',syncLocale);
syncLocale();
