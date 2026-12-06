# Ściąga: polecenia na serwer

Wklejasz w Termiusie po zalogowaniu na serwer.

## Hasło do panelu pytań (quizz.tomg.com.pl/admin)

Pokaż obecne hasło:
```
cd ~/quizz && bash deploy/admin-password.sh
```

Ustaw nowe, losowe hasło (od razu je pokaże):
```
cd ~/quizz && bash deploy/admin-password.sh nowe
```

Ustaw własne hasło (min. 6 znaków: litery, cyfry, `.` `_` `-`):
```
cd ~/quizz && bash deploy/admin-password.sh MojeHaslo
```

Po zmianie hasła nie trzeba restartu. Logowanie w panelu wystarcza na 30 dni.
Po 10 złych hasłach logowanie blokuje się na 15 minut.

## Gra

Ręczne wdrożenie (normalnie dzieje się samo po zmianach):
```
cd ~/quizz && bash deploy.sh
```

Wersja i czy ktoś teraz gra:
```
curl -s localhost:3100/health
```

Ostatnie logi:
```
journalctl -u quiz -n 50 --no-pager
```

Nie wdrażaj w trakcie gry: restart kasuje pokoje.
