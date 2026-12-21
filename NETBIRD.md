# Windows и iPhone через NetBird

Видео обрабатывает ноутбук, поэтому на время монтажа отключите переход в спящий режим

Для работы только на ноутбуке достаточно первых двух шагов

## 1. Windows 11 x64

Пропустите уже установленные компоненты

В PowerShell от администратора

```powershell
wsl --install --no-distribution
winget install -e --id Git.Git
winget install -e --id Docker.DockerDesktop
```

Перезагрузите Windows и запустите Docker Desktop с WSL 2 и Linux-контейнерами

## 2. Запуск в обычном PowerShell

Первая сборка скачает модели

```powershell
Set-Location $HOME
git clone https://github.com/kisspeeker/skleyka.git
Set-Location "$HOME\skleyka"
docker compose up -d --build --wait
Start-Process 'http://127.0.0.1:3000/'
```

## 3. Приватная сеть

1. Подключите ноутбук и iPhone к одной сети [NetBird Cloud](https://app.netbird.io/)
2. В Peers добавьте ноутбук в группу `homelab-skleyka`, а iPhone в `homelab-clients`
3. В Access Control разрешите TCP 8443 от `homelab-clients` к `homelab-skleyka`
4. Проверьте Default и другие политики — широкие разрешения сохраняют доступ посторонних устройств
5. Скопируйте NetBird IPv4 ноутбука из Peers

У Склейки нет встроенной авторизации — не открывайте порты на роутере

## 4. HTTPS через Caddy

В папке проекта создайте `.env` с адресом NetBird ноутбука

```powershell
$meshIP = Read-Host 'NetBird IPv4 ноутбука'
if (Test-Path .env) { notepad.exe .env } else { "NETBIRD_IP=$meshIP" | Set-Content .env -Encoding ascii }
```

Если открылся Блокнот, сохраните строку `NETBIRD_IP=100.80.10.20` со своим IP

Используйте только IP NetBird — привязка к `0.0.0.0` откроет порт на всех интерфейсах

```powershell
docker compose -f compose.yaml -f compose.netbird.yaml up -d --build --wait
docker compose -f compose.yaml -f compose.netbird.yaml cp https:/data/caddy/pki/authorities/local/root.crt ./netbird-root.crt
curl.exe --cacert ./netbird-root.crt -I "https://${meshIP}:8443/"
Write-Output "https://${meshIP}:8443/"
```

Если сертификат ещё не создан, повторите копирование через несколько секунд

Проверьте ответ HTTP 200

## 5. iPhone

1. Передайте по доверенному каналу только свой `netbird-root.crt`
2. Откройте сертификат и установите профиль в Настройки → Основные → VPN и управление устройством
3. Включите доверие в Основные → Об этом устройстве → Доверие сертификатам
4. Включите NetBird и откройте адрес из последней команды в Safari
5. Выберите Поделиться → На экран «Домой»
6. Запустите с иконки и разрешите уведомления при первом монтаже на iOS 16.4+
7. Проверьте в частной вкладке Safari, что без NetBird адрес недоступен

Корневой сертификат может подтверждать и другие сайты — храните закрытый ключ только в Docker

## 6. Эксплуатация

- Держите ноутбук включённым без сна, с запущенными Docker Desktop и NetBird
- Перед закрытием PWA дождитесь окончания всех загрузок
- Перед обновлением или остановкой дождитесь завершения очереди
- История привязана к браузеру и адресу — скачайте важные ZIP перед сменой стенда

Обновление из папки проекта

```powershell
git pull --ff-only
docker compose -f compose.yaml -f compose.netbird.yaml up -d --build --wait
```

Остановка с сохранением архивов и сертификатов

```powershell
docker compose -f compose.yaml -f compose.netbird.yaml down
```

Без NetBird используйте `docker compose up -d --build --wait` и `docker compose down`

Флаг `down -v` удалит тома с архивами и сертификатами

## Если нет связи

```powershell
netbird status
docker compose -f compose.yaml -f compose.netbird.yaml ps
docker compose -f compose.yaml -f compose.netbird.yaml logs --tail 30 https
```

При смене NetBird IP повторите шаг 4

Если мешает брандмауэр Windows, разрешите входящий TCP 8443 только от NetBird IP телефона
