# Личный VPS · Docker + NetBird

Для монтажа с телефона достаточно держать включённым VPS и подключаться к нему через NetBird

Для Ubuntu 24.04 x86-64 с Docker Compose v2 и NetBird на самом хосте

Ориентир для одного монтажа — 4 vCPU, 8 ГиБ ОЗУ и SSD с запасом под видео

Профиль ограничивает «Склейку» до 3 CPU и 5 ГиБ, фактическая скорость зависит от VPS

Whisper Small, Silero VAD, DeepFilterNet и FFmpeg работают на CPU сервера

## 1. Закрыть доступ извне

- Оставьте SSH доступным со своего адреса и сохраните текущую SSH-сессию
- В облачном файрволе закройте публичные TCP 3000 и 8443, включая IPv6
- Не полагайтесь только на UFW при публикации портов Docker
- Используйте актуальный [Docker Engine с Compose](https://docs.docker.com/engine/install/ubuntu/) от root и [NetBird для Linux](https://docs.netbird.io/get-started/install/linux)
- У приложения нет своего входа, доступ определяется политиками NetBird

Проверить хост и подключить его к своей сети

```bash
uname -m
free -h
df -h /
sudo systemctl enable --now docker netbird
sudo docker compose version
sudo netbird up
sudo netbird status
sudo netbird status --ipv4
```

Ожидаются `x86_64`, работающий Docker и IPv4 из Peers

В панели NetBird добавьте VPS в группу `homelab-skleyka`, телефон и ноутбук в `homelab-clients`

Разрешите односторонний TCP 8443 от `homelab-clients` к `homelab-skleyka`

Проверьте, что Default и другие правила не открывают хост всем участникам сети

## 2. Собрать и запустить

Для первой установки на новом хосте

```bash
sudo apt update
sudo apt install -y git curl
git clone https://github.com/kisspeeker/skleyka.git ~/skleyka
cd ~/skleyka
mesh_ip=$(sudo netbird status --ipv4)
echo "$mesh_ip"
```

Сверьте адрес с Peers и создайте локальный файл настроек один раз

```bash
test -n "$mesh_ip" && test ! -e .env && cat >.env <<ENV
COMPOSE_FILE=compose.yaml:compose.netbird.yaml:compose.vps.yaml
NETBIRD_IP=$mesh_ip
SKLEYKA_CPUS=3
SKLEYKA_MEMORY=5g
ENV
cat .env
sudo docker compose config --services
```

В списке должны быть `skleyka` и `https`

Если `.env` уже есть, проверьте его вручную перед запуском

```bash
sudo docker compose up -d --build --wait
sudo docker compose ps
sudo docker compose cp https:/data/caddy/pki/authorities/local/root.crt ./netbird-root.crt
sudo chmod 644 netbird-root.crt
curl -fsSI --cacert netbird-root.crt "https://${mesh_ip}:8443/"
echo "https://${mesh_ip}:8443/"
```

Ожидается HTTP 200, порт 3000 только на 127.0.0.1 и 8443 только на IP NetBird

Если Caddy ещё создаёт сертификат, повторите команды с копирования

## 3. Подключить iPhone

Скопируйте только публичный сертификат по SSH на свой компьютер

```bash
scp USER@HOST:skleyka/netbird-root.crt .
```

Вместо USER@HOST укажите свой SSH-адрес

[Установите сертификат и PWA на iPhone](MESH.md#3-установить-pwa)

Доверие к этому корню действует на всём устройстве, храните ключи Caddy в секрете

С другого устройства вне разрешённой группы убедитесь, что адрес не открывается

Загрузите короткий ролик с речью и проверьте клипы и SRT

Вход через NetBird нужен для загрузки исходника и получения результата

Смена стенда меняет адрес PWA, настройки и история автоматически не переносятся

## 4. Обслуживание

Перед обновлением дождитесь завершения очереди, незаконченные задания прервутся

```bash
cd ~/skleyka
git pull --ff-only
sudo docker compose up -d --build --wait
sudo docker compose ps
```

Если меняли только Caddyfile, перечитайте его

```bash
sudo docker compose exec https caddy reload --config /etc/caddy/Caddyfile
```

После перезагрузки при недоступности сервиса проверьте адрес и повторите запуск

```bash
cd ~/skleyka
sudo netbird status --ipv4
sudo docker compose up -d --wait
sudo docker compose logs --tail 40
sudo docker stats --no-stream
df -h /
sudo docker compose exec skleyka du -sh /app/.pending-results
```

При смене IP обновите NETBIRD_IP в .env и адрес PWA

Готовые архивы удаляются через 7 дней или вручную раньше, скачивайте важные ZIP отдельно

Остановить без удаления томов

```bash
sudo docker compose down
```

Не добавляйте `-v` — потеряете архивы, ключ уведомлений и сертификаты

На VPS для экспериментального CapCut Web можно открыть локальный адрес с ноутбука через SSH

```bash
ssh -N -L 127.0.0.1:3000:127.0.0.1:3000 USER@HOST
```

Откройте http://127.0.0.1:3000 на ноутбуке до начала нового монтажа

Для передачи клипов на iPhone туннель не нужен
