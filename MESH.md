# iPhone через NetBird · macOS и Linux

Через NetBird можно отправлять видео на домашний компьютер и забирать готовые клипы с iPhone

Сначала запустите Склейку на [Mac](MACOS.md) или [Linux](LINUX.md)

## 1. Ограничить доступ

1. Подключите хост и iPhone к одной сети [NetBird](https://app.netbird.io/)
2. В Peers добавьте хост в группу `homelab-skleyka`, а iPhone в `homelab-clients`
3. В Access Control разрешите TCP 8443 от `homelab-clients` к `homelab-skleyka`
4. Проверьте, что Default и другие политики не дают доступ остальным устройствам
5. Скопируйте IPv4 хоста из Peers

У приложения нет авторизации — не пробрасывайте порты на роутере

## 2. Включить HTTPS

В терминале хоста откройте файл настроек

```bash
cd ~/skleyka
nano .env
```

Добавьте или замените строку со своим IPv4 из NetBird

```dotenv
NETBIRD_IP=100.80.10.20
```

Сохраните через Ctrl+O, Enter, Ctrl+X

На Linux с Docker от root добавляйте `sudo` перед каждой командой `docker`

```bash
docker compose -f compose.yaml -f compose.netbird.yaml up -d --wait
docker compose -f compose.yaml -f compose.netbird.yaml cp https:/data/caddy/pki/authorities/local/root.crt ./netbird-root.crt
mesh_ip=$(sed -n 's/^NETBIRD_IP=//p' .env)
curl -fsSI --cacert ./netbird-root.crt "https://${mesh_ip}:8443/"
echo "https://${mesh_ip}:8443/"
```

Если Caddy ещё создаёт сертификат, повторите команды начиная с копирования

Ожидаемый ответ — HTTP 200

## 3. Установить PWA

1. Передайте на iPhone только `netbird-root.crt` по доверенному каналу
2. Откройте файл и установите профиль в Настройки → Основные → VPN и управление устройством
3. Включите доверие в Основные → Об этом устройстве → Доверие сертификатам
4. Включите NetBird и откройте адрес из последней команды в Safari
5. Выберите Поделиться → На экран «Домой»
6. Отключите NetBird и проверьте в частной вкладке, что сервер недоступен
7. Включите NetBird обратно и проверьте отправку короткого видео

У каждого хоста свой адрес и корневой сертификат

Удалите профиль после тестирования хоста — доверие к корневому сертификату распространяется и на другие сайты

История и настройки привязаны к адресу и браузеру

Скачайте важные ZIP перед сменой хоста

После загрузки исходников можно закрыть PWA, пока хост работает без сна

## 4. Управление из папки проекта

Обновить после завершения очереди

```bash
cd ~/skleyka
git pull --ff-only
docker compose -f compose.yaml -f compose.netbird.yaml up -d --build --wait
```

Проверить состояние и логи

```bash
docker compose -f compose.yaml -f compose.netbird.yaml ps
docker compose -f compose.yaml -f compose.netbird.yaml logs --tail 30 https
```

Если после перезагрузки порт недоступен, подключите NetBird и повторите шаг 2

Остановить с сохранением архивов и сертификатов

```bash
docker compose -f compose.yaml -f compose.netbird.yaml down
```

Не добавляйте `-v` — этот флаг удалит тома с архивами и ключами
