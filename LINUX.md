# Склейка на Linux

Для работы на этом компьютере достаточно Docker, для доступа с iPhone понадобится [NetBird](MESH.md)

Для VPS используйте [отдельную инструкцию](VPS.md)

## 1. Подготовить Ubuntu или Debian

Проверьте архитектуру хоста — для текущего образа нужна `x86_64` или настроенная эмуляция amd64

```bash
uname -m
sudo apt update
sudo apt install -y git curl
```

Если Docker ещё нет, установите Docker Engine с плагином Compose по инструкции для [Ubuntu](https://docs.docker.com/engine/install/ubuntu/) или [Debian](https://docs.docker.com/engine/install/debian/)

```bash
sudo systemctl enable --now docker
sudo docker compose version
```

## 2. Запустить

Первая сборка скачает модели

```bash
cd ~
git clone https://github.com/kisspeeker/skleyka.git
cd ~/skleyka
sudo docker compose up -d --build --wait
curl -fsSI http://127.0.0.1:3000/
```

Ожидаемый ответ — HTTP 200

Откройте [Склейку](http://127.0.0.1:3000/) на хосте и проверьте монтаж короткого ролика со звуком

Для сервера без рабочего стола или доступа с iPhone перейдите к [настройке NetBird и HTTPS](MESH.md)

## 3. Обновить локальную версию без NetBird

```bash
cd ~/skleyka
git pull --ff-only
sudo docker compose up -d --build --wait
```

Остановить после завершения очереди

```bash
cd ~/skleyka
sudo docker compose down
```
