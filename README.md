# TomGizz

**TomGizz** – gra imprezowa w stylu Buzz!: pytania na telewizorze, telefony jako przyciski.
Specyfikacja i plan prac: [CLAUDE.md](CLAUDE.md).

- TV: `https://quizz.tomg.com.pl/tv`
- Telefony: `https://quizz.tomg.com.pl` (albo kod QR z telewizora)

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

```
cd ~/quizz && bash deploy.sh
```

Logi: `journalctl -u quiz -n 50 --no-pager`
