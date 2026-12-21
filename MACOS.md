# Склейка на macOS

Mac обрабатывает видео даже после закрытия вкладки, пока он включён и не перешёл в спящий режим

## 1. Подготовить Mac

Установите [Docker Desktop](https://docs.docker.com/desktop/setup/install/mac-install/) для своего процессора и запустите приложение

Откройте Терминал и выполните команды по очереди

Если macOS предложит установить инструменты разработчика для Git, подтвердите установку

```bash
git --version
docker compose version
uname -m
docker run --rm --platform linux/amd64 alpine uname -m
```

На Apple Silicon первая проверка архитектуры покажет `arm64`, последняя должна показать `x86_64`

На Intel обе команды покажут `x86_64`

На Apple Silicon сборка и монтаж идут через эмуляцию и могут занять больше времени

Если эмуляция не запускается, выберите Apple Virtualization Framework и включите Rosetta в настройках Docker Desktop, затем повторите проверку

## 2. Запустить

Первая сборка скачает модели

```bash
cd ~
git clone https://github.com/kisspeeker/skleyka.git
cd ~/skleyka
docker compose up -d --build --wait
open http://127.0.0.1:3000/
```

Проверьте монтаж короткого ролика со звуком и скачивание ZIP

Для работы с iPhone перейдите к [настройке NetBird и HTTPS](MESH.md)

Чтобы Mac не заснул во время монтажа, оставьте крышку открытой и запустите в отдельном окне до завершения очереди

```bash
caffeinate -i
```

Завершите команду через Ctrl+C

## 3. Обновить локальную версию без NetBird

```bash
cd ~/skleyka
git pull --ff-only
docker compose up -d --build --wait
```

Остановить после завершения очереди

```bash
cd ~/skleyka
docker compose down
```
