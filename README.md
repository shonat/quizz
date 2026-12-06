# TomGizz

**TomGizz** – gra imprezowa w stylu Buzz!: pytania na telewizorze, telefony jako przyciski.
Specyfikacja i plan prac: [CLAUDE.md](CLAUDE.md).

Wszyscy wchodzą na `https://quizz.tomg.com.pl` i wybierają „📱 Gram” albo „📺 Ekran gry”
(wybór jest zapamiętany na urządzeniu). Gracze mogą też po prostu zeskanować kod QR z ekranu gry.
Bezpośrednio: ekran gry `/tv`, zmiana wyboru `/?wybor=1`.

## Lokalnie

```
npm install
npm test
HOST=0.0.0.0 npm start      # http://localhost:3100/tv
```

## Pierwsza instalacja na serwerze (raz)

```
cd ~ && git clone https://github.com/shonat/quizz.git && cd quizz
bash deploy/install.sh
sudo certbot --nginx -d quizz.tomg.com.pl
```

Jeśli brakuje Node.js:
```
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
```

## Aktualizacja

Automatycznie: po każdym pushu do `main` GitHub Actions uruchamia testy, a potem łączy się
przez SSH z serwerem i wdraża (`.github/workflows/deploy.yml`). Sekrety w repo:
`DEPLOY_HOST` (IP serwera), `DEPLOY_USER` (`ubuntu`), `DEPLOY_KEY` (klucz prywatny), opcjonalnie `DEPLOY_PORT`.
Klucz na serwerze ma wymuszoną komendę, więc może tylko uruchomić wdrożenie.

W trakcie gry restart jest odkładany. Zapasowy timer (co minutę, wdroży po grze):
`cd ~/quizz && bash deploy/install-autodeploy.sh`

Ręcznie: `cd ~/quizz && bash deploy.sh`

Co robiło autowdrażanie: `journalctl -u quiz-autodeploy -n 20 --no-pager`
Wersja na serwerze: `curl -s localhost:3100/health`

Logi: `journalctl -u quiz -n 50 --no-pager`
