# TomGizz – gra imprezowa w stylu Buzz!

Ten plik to specyfikacja projektu dla Claude Code. Czytaj go na początku każdej sesji.

Nazwa aplikacji: **TomGizz** (logo: „TOM” białe + „GIZZ” żółte). Adres i usługa zostają: `quizz.tomg.com.pl`, `quiz.service`.

## Cel

Gra quizowa dla 1–8 graczy (14+), w stylu Buzz! z PS3.
- **Telewizor** (przeglądarka TV Bro na Google TV, TCL) pokazuje pytania, czas, wyniki i komentarze prowadzącego.
- **Telefony graczy** są przyciskami: każdy wchodzi na stronę, wpisuje imię i odpowiada 4 kolorowymi przyciskami.
- Ma być **zabawnie i z rywalizacją**, bez animowanych postaci. Muzykę w tle gracze puszczają sami ze Spotify, a gra ma tylko krótkie efekty dźwiękowe.
- Wszystkie odpowiedzi muszą być **pewne i sprawdzone w źródłach**.

Język gry: polski. Właściciel: Tomasz. Rozmawiamy po polsku.

## Infrastruktura

- Serwer: Oracle Cloud (OCI), Ubuntu, nginx + certbot, DNS przez Cloudflare (domena `tomg.com.pl`).
- Inne aplikacje na serwerze: todo (port 3000), szlak (port 8010). **Nie ruszać ich konfiguracji.**
- Quiz: subdomena `quizz.tomg.com.pl`, aplikacja Node na porcie **3100**, nginx jako reverse proxy **z obsługą WebSocket**:
  ```
  location / {
      proxy_pass http://127.0.0.1:3100;
      proxy_http_version 1.1;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade";
      proxy_set_header Host $host;
  }
  ```
- Uruchamianie: usługa systemd (`quiz.service`) z automatycznym restartem.
- Kod na GitHubie. **Autowdrażanie**: GitHub Actions (`.github/workflows/deploy.yml`) po pushu do `main` robi testy, potem SSH na serwer (sekrety `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_KEY`, `DEPLOY_KNOWN_HOSTS`; klucz z wymuszoną komendą) i uruchamia `deploy/autodeploy.sh` → `deploy.sh` (pull, `npm ci` tylko przy zmianie lockfile, restart). Ręcznie: `bash deploy.sh`.
- Po wdrożeniu (nowa wersja `VERSION` = hash commita) serwer wysyła ją przy połączeniu (`version`), a otwarte strony TV i telefonów same się przeładowują, żeby nie działał stary kod.
- Restart serwera kasuje pokoje (są w pamięci), dlatego Tomasz nie wdraża w trakcie gry.
- Tomasz często pracuje z iPada lub telefonu (Termius, SSH/SFTP), więc polecenia mają być krótkie i do skopiowania.

## Stos technologiczny

- Node.js (LTS) + Express + Socket.IO.
- Frontend: czysty HTML/CSS/JS, bez frameworków i bez kroku budowania.
- Pytania: pliki JSON w repo (`data/questions/*.json`), a pytania własne dodawane przez panel trafiają do `data/custom.json` (poza gitem albo z kopią zapasową).
- Kod QR do dołączenia: pakiet `qrcode` (generowany na serwerze).
- Dźwięki: Web Audio API (generowane w przeglądarce, bez plików).

### Ograniczenia ekranu TV (ważne!)

- Przeglądarka TV używa **starego Android WebView** (TV Bro), a telewizor ma mało RAM-u (ok. 2 GB).
- JS: unikać nowości (`?.`, `??`, `**`, top-level await). Pisać jak w ES2017.
- CSS: bez `light-dark()`, `:has()` i container queries. Zwykły flex/grid.
- Ekran 1920×1080 oglądany z kanapy: duże fonty (min. 32 px dla treści), wysoki kontrast.
- Sterowanie pilotem: strzałki + OK (keyCode 13/23) w trybie bezpośredniej nawigacji TV Bro. Wszystko na ekranie TV musi dać się obsłużyć **tylko strzałkami i OK**. Najlepiej, żeby po rozpoczęciu gry sterował nią host z telefonu.
- Animacje lekkie (transform/opacity), bez ciężkich efektów.

## Ekrany

### Strona główna (`/`): wybór roli

Na `quizz.tomg.com.pl` urządzenie wybiera „📱 Gram” albo „📺 Ekran gry” (obsługa też pilotem). Wybór jest pamiętany w localStorage (`quiz.role`): gracz trafia od razu do dołączania, ekran od razu na `/tv`. Link z QR (`/?r=KOD`) i trwająca gra zawsze prowadzą do gracza. Zmiana wyboru: `/?wybor=1` (link na stronie gracza i przycisk w rogu ekranu gry).

### Ekran główny (`/tv`, alias `/ekran`)

Ekranem gry może być telewizor (TV Bro), **iPad albo komputer** w zwykłej przeglądarce. Cała scena jest projektowana w 1920×1080 i skalowana do okna (proporcje zachowane, bez przewijania), więc wygląda tak samo wszędzie. Na iPadzie i komputerze jest przycisk „Pełny ekran” i blokada wygaszania ekranu (Wake Lock, jeśli jest). Ograniczenia TV niżej nadal obowiązują, bo TV to najsłabsze z tych urządzeń.

1. **Lobby**: duży kod pokoju (4 litery) + QR + adres. Lista graczy z kolorami i awatarami-emoji. Wybór kategorii i długości gry.
2. **Pytanie**: kategoria, treść, 4 odpowiedzi w kolorach (niebieski, pomarańczowy, zielony, żółty, jak w Buzz), pasek czasu, ikonki „odpowiedział” przy graczach (bez zdradzania odpowiedzi).
3. **Odsłonięcie**: poprawna odpowiedź, kto trafił, punkty, krótki zabawny komentarz prowadzącego, opcjonalnie ciekawostka.
4. **Ranking** między rundami: słupki z animacją wzrostu.
5. **Finał / podium** z tytułami dla graczy (np. „Najszybszy palec”, „Mistrz pudła”).

### Telefon (`/` lub `/join`)
- Dołączenie: kod pokoju (lub z QR), imię, wybór koloru lub emoji.
- W trakcie gry: 4 duże przyciski w kolorach odpowiedzi, wibracja przy zatwierdzeniu (`navigator.vibrate`, jeśli jest).
- Po odpowiedzi: „Odpowiedziałeś, czekaj…”, a po odsłonięciu wynik (dobrze/źle, +punkty, miejsce).
- Pierwszy gracz zostaje **hostem**: na telefonie ma też przyciski „Start”, „Dalej”, „Pauza”, „Zakończ”.
- Ponowne połączenie po odświeżeniu lub utracie sieci (token w localStorage) bez utraty punktów.
- **Rozpoznawanie urządzenia**: serwer nadaje telefonowi trwały identyfikator (ciasteczko `qd` na 2 lata, kopia w localStorage). Profil urządzenia (imię, emoji, kolor) jest pamiętany w `data/profiles.json` (poza gitem) i w localStorage, więc przy kolejnej grze imię i awatar są już wpisane. Gdy token zginie, telefon proponuje „Wróć do gry jako …” po identyfikatorze urządzenia.
- Model telefonu (np. „iPhone”, „Samsung SM-S911B”) z User-Agent i Client Hints, pokazywany małym drukiem na TV.
- Kod pokoju wpisuje się sam z linku QR, a gdy jest tylko jeden otwarty pokój, podpowiada go telefon.
- **Gra zdalna** (dla gracza spoza pokoju): przy dołączaniu „Skąd grasz?” 📺 Przy ekranie / 🌍 Zdalnie (pamiętane w localStorage, zmiana w lobby i w trakcie gry). Zdalny gracz widzi na telefonie kategorię, treść pytania, pasek czasu i odpowiedzi na przyciskach, a po odsłonięciu komentarz, ciekawostkę i ranking. Lektor gra z jego telefonu. Link „📤 Zaproś kogoś zdalnie” (`/?r=KOD`). Na TV zdalni mają 🌍. Głos rozmowy (np. Messenger, Discord) gracze organizują sami.
- **Solo na telefonie** (bez ekranu): przycisk „🎮 Graj solo na telefonie” na ekranie dołączania (`player:solo`). Serwer zakłada pokój bez TV (`room.solo`), gracz jest hostem i zawsze gra zdalnie (wszystko na telefonie, też lektor i efekty). Pokoju solo nie podpowiadamy innym i nie da się do niego dołączyć. Na koniec telefon pokazuje „Trafienia X z Y” i najszybszą dobrą odpowiedź.

### Panel pytań (`/admin`, chroniony hasłem z `.env`)
- Lista, wyszukiwanie i filtr po kategorii, trudności i pochodzeniu (własne / z repo).
- Dodawanie i edycja własnych pytań (te same pola co niżej). Zapis przechodzi tę samą walidację co `npm run validate` (też duplikaty względem całego banku). Nowe pytanie od razu trafia do gry.
- Pytania z repo są tylko do odczytu („📄 Kopiuj jako własne”), bo `git pull` nadpisałby zmiany.
- Własne mają id `<prefiks>-wNNNN` (np. `muz-w0001`) i są w `data/custom.json` (poza gitem; przed każdym zapisem kopia `custom.json.bak`).
- Import JSON (plik lub wklejony tekst): własne o tym samym id są podmieniane, błędne pomijane z opisem. Eksport: własne albo wszystkie (opcjonalnie jedna kategoria).
- Hasło: `ADMIN_PASSWORD` w `.env`, czytane przy każdym logowaniu (zmiana bez restartu). Pokazanie / zmiana: `bash deploy/admin-password.sh [nowe|HASŁO]`. Sesja: ciasteczko `qa` na 30 dni; limit 10 błędnych prób na 15 min.

## Rundy (styl Buzz)

Zasady dla graczy są na stronie `/zasady` (`public/zasady.html`, link w lobby telefonu i adres na TV). **Każda zmiana zasad = zmiana tutaj, na `/zasady` i w opisie rundy (`desc` w `src/game.js`).**

Kolejność rund (`ROUND_PLAN` w `src/game.js`). „Odsłanianie” jest **opcją** hosta (przycisk w lobby na telefonie, `settings.uncover`, domyślnie wyłączone; TV pokazuje „🧩 Z rundą »Odsłanianie«”), więc standardowo jest 6 rund. Przy 1 graczu (solo) pomijamy rundy oznaczone „2+”, więc jest 4 (z Odsłanianiem 5). „Odsłanianie” odpada też, gdy w wybranych kategoriach nie ma pytań z obrazkiem (lobby liczy rundy z tym uwzględnieniem). Długość gry (`LENGTHS`): krótka 3, średnia 5, długa 7 pytań na rundę, albo host wpisuje własną liczbę 1–15 (`settings.perRound`; pole z −/+ na telefonie, TV pokazuje „Własna”). Każda runda zaczyna się ekranem wstępu z opisem (5 s).

1. **🔥 Rozgrzewka** (`warmup`): dobra odpowiedź = 500 pkt, czas 20 s.
2. **⚡ Kto pierwszy, ten lepszy** (`fastest`): 1000 → 200 pkt liniowo od czasu odpowiedzi, czas 15 s.
3. **🧩 Odsłanianie** (`uncover`, opcja hosta, tylko pytania z `image` bez `answerImages` i bez `noUncover` (mapy z zaznaczonym miejscem się nie nadają), losowane osobno i bez powtórki tej samej flagi w innej rundzie): obrazek zakryty 12 kafelkami (4×3), które znikają w losowej kolejności, po równo przez 75% czasu (wszystkie po 15 s). Punktacja jak w „Kto pierwszy”: 1000 → 200 pkt, czas 20 s. Kolejność kafelków wysyła serwer, TV i telefon zdalnego gracza liczą je z pozostałego czasu (lektor i pauza wstrzymują).
4. **🦹 Złodziej punktów** (`steal`, 2+): dobra = 250 pkt. Najszybszy z dobrą odpowiedzią wybiera na telefonie rywala z punktami > 0 i zabiera mu 500 pkt (najwyżej tyle, ile ma). 15 s na wybór, potem (albo po „Dalej” hosta) kradzież liderowi. Nikt nie trafił albo rywale mają 0 → bez kradzieży.
5. **💣 Gorący ziemniak** (`bomb`, 2+, jak w Buzz): bomba na start u lidera (remis = losowo). **Odpowiada tylko trzymający** (10 s), reszta kibicuje. Dobrze: +250 pkt i trzymający sam wybiera na telefonie, komu podać bombę (10 s, potem albo po „Dalej” hosta losowo, najpierw obecni). Źle lub bez odpowiedzi: bomba zostaje. Ukryty lont 10–30 s **łącznego czasu odpowiadania trzymających** (lektor, odsłonięcie i wybór nie liczą się; lont nie trafia do klientów). Koniec lontu kończy pytanie: wybuch u trzymającego, −500 pkt (nie poniżej 0), nowa bomba u lidera (nie u ofiary). Na koniec rundy bomba zawsze wybucha u trzymającego (po ostatnim pytaniu najpierw podanie, potem wybuch u odbiorcy).
6. **🎲 Ryzyko** (`risk`): przed każdym pytaniem faza obstawiania (15 s, widać tylko kategorię): stałe kwoty 0/250/500/750/1000 pkt (`BET_STEPS`, najwyżej `maxStake`), ale nie więcej, niż gracz ma (telefon pokazuje wtedy „Va banque!” za wszystko i chowa większe kwoty), brak wyboru = 0, wszyscy obstawili lub „Dalej” hosta → pytanie. Dobrze: stawka + 100 pkt; źle lub bez odpowiedzi: −stawka. Czas 20 s.
7. **⏱ Finał na czas** (`final`): start z co najmniej 500 pkt. Punkty topnieją w czasie odpowiadania, aż gracz odpowie. Tempo = średni wynik / (40% czasu finału), zaokrąglone do 10, min. 20 pkt/s; bonus za dobrą = 5 s topnienia, ale co najmniej tyle, ile się stopiło (dobra odpowiedź nigdy nie daje minusa). Odsłonięcie pokazuje rozbicie „⏱ −stopione · ✅ +bonus” (TV pod wynikiem gracza, telefon w komunikacie). Wynik ≤ 0 → odpada (💀, nie odpowiada, nie blokuje odsłonięcia). Finał kończy się, gdy zostanie 1 gracz (solo: 0) albo skończą się pytania. Remis na 0: wyżej ten, kto odpadł później.

Podium (2+ graczy): tytuły „Najszybszy palec”, „Chodząca encyklopedia”, „Mistrz pudła”, „Król złodziei” (najwięcej ukradzionych), „Saper amator” (najwięcej wybuchów). Solo: „Trafienia” (X z Y) i „Najszybsza dobra odpowiedź”.

## Lektor (czytanie pytań)

- Piper TTS (https://github.com/rhasspy/piper) na serwerze, w `vendor/` (poza gitem). Instalacja: `bash deploy/install-piper.sh [darkman|gosia|mc_speech]` (głos zapisuje się w `.env` jako `PIPER_MODEL`).
- Nagrania robione **na bieżąco przy starcie gry** (pytania po kolei w tle, w trakcie wstępu rundy) i trzymane w `data/tts/<hash>.wav` (poza gitem). Nazwa = hash głosu i treści, więc poprawione pytanie dostaje nowe nagranie.
- Przebieg pytania z lektorem: TV pokazuje treść i odtwarza nagranie, odpowiedzi są ukryte, telefony czekają. Czas na odpowiedź rusza dopiero po przeczytaniu. Gdy nagranie nie zdąży (3 s), gra idzie dalej bez lektora.
- Komentarze prowadzącego też są czytane (stałe teksty przygotowane z góry, z imieniem na bieżąco).
- Host włącza/wyłącza lektora w lobby. TV może wymagać jednego OK na pilocie (odblokowanie dźwięku); lobby to podpowiada.
- Licencja polskich głosów: używamy prywatnie, niekomercyjnie (są wątpliwości co do danych treningowych).

## Humor

- Krótkie teksty prowadzącego po pytaniu (losowane, kilka wariantów): np. gdy nikt nie trafił, gdy wszyscy trafili, gdy ktoś odpowiedział w 0,5 s, gdy lider spada.
- Pytania mogą mieć jedną absurdalną, zabawną odpowiedź wśród błędnych, ale **poprawna musi być faktem**.
- Teksty w pliku `data/host-lines.json`, żeby łatwo dopisywać.

## Format pytania

```json
{
  "id": "muz-0001",
  "category": "muzyka",
  "difficulty": 2,
  "question": "Z jakiego kraju pochodzi zespół ABBA?",
  "answers": ["Norwegia", "Szwecja", "Dania", "Finlandia"],
  "correct": 1,
  "fact": "Nazwa to pierwsze litery imion członków zespołu.",
  "source": "https://pl.wikipedia.org/wiki/ABBA",
  "verified": "2026-12-06"
}
```

- `difficulty`: 1 = łatwe, 2 = średnie, 3 = trudne.
- Kolejność odpowiedzi mieszana przy wyświetlaniu (serwer pamięta, która jest poprawna).
- Telefony **nie dostają** informacji o poprawnej odpowiedzi przed odsłonięciem.

### Zasady jakości pytań (obowiązkowe)

- Każde pytanie ma pole `source` z linkiem, który faktycznie potwierdza odpowiedź. Claude Code **sprawdza** to wyszukiwaniem w sieci, a nie z pamięci.
- Tylko fakty stabilne w czasie. Unikać „obecnie”, „najnowszy”, rekordów, które mogą się zmienić, oraz liczb, co do których źródła się różnią.
- Jedna bezspornie poprawna odpowiedź. Błędne odpowiedzi muszą być na pewno błędne.
- Bez pytań politycznych, religijnych, obraźliwych i drastycznych.
- Pytania wątpliwe trafiają do `data/review.json`, nie do gry.
- Przed dodaniem paczki uruchamiany jest skrypt walidacji (`npm run validate`): format, duplikaty, 4 odpowiedzi, poprawny indeks, obecność źródła.

## Pytania obrazkowe

Pytanie może mieć obrazek w treści albo obrazki zamiast tekstowych odpowiedzi. Obrazki pokazuje TV (większy obrazek, niższe przyciski odpowiedzi), a telefony nadal mają 4 kolorowe przyciski, jak w Buzz. Wyjątek: gracz zdalny widzi obrazek z pytania na telefonie.

### Rodzaje
- **Flaga**: „Jakiego kraju to flaga?” (1 obrazek, 4 nazwy) albo odwrotnie: „Która to flaga Chile?” (4 flagi w kolorowych ramkach).
- **Kontur**: kraj, wyspa albo województwo jako sylwetka.
- **Zbliżenie**: wycinek znanego obrazu, budynku lub zwierzęcia („co to jest?”).
- **Odsłanianie**: obrazek zakryty kafelkami, które znikają po kolei. Im wcześniej odpowiesz, tym więcej punktów (pasuje do „Kto pierwszy”).
- **Rebus z emoji**: np. 🦁👑 = „Król Lew”. Nie potrzebuje plików, sam tekst.

### Format (rozszerzenie)
```json
{
  "id": "swi-flag-0001",
  "category": "swiat",
  "type": "image",
  "image": "flags/cl.svg",
  "question": "Jakiego kraju to flaga?",
  "answers": ["Chile", "Teksas", "Kuba", "Portoryko"],
  "correct": 0,
  "credit": "Wikimedia Commons, domena publiczna",
  "source": "https://pl.wikipedia.org/wiki/Flaga_Chile",
  "verified": "2026-12-06"
}
```
- `image`: ścieżka względem `public/img/`. `answerImages`: opcjonalnie tablica 4 ścieżek, gdy odpowiedzi są obrazkami.
- `credit`: licencja i autor. Licencję CC BY pokazujemy małym drukiem na ekranie odsłonięcia.

### Zasady
- Pliki trzymamy **lokalnie w repo** (`public/img/...`), bez linkowania do obcych stron, bo TV nie może zależeć od cudzego serwera.
- Tylko materiały wolne: domena publiczna, CC0, CC BY (z podpisem). Bez logo firm i kadrów z filmów.
- Preferowany **SVG** (flagi, kontury), bo jest mały i ostry na 1080p. Zdjęcia w JPG do 1280 px i ok. 200 KB, bo TV ma mało RAM-u.
- Kontury generuje skrypt z danych Natural Earth (domena publiczna), a nie ręcznie.
- Bez krajów ze spornymi granicami w konturach (zasada „bez polityki”).
- Uwaga na bardzo podobne flagi (Czad/Rumunia, Indonezja/Monako): jako błędne odpowiedzi tylko wtedy, gdy różnica jest widoczna na TV.
- Odsłanianie przez znikające kafelki (opacity), a nie przez `filter: blur`, bo stary WebView by nie wyrobił.
- TV wczytuje z wyprzedzeniem obrazek następnego pytania w trakcie odsłonięcia bieżącego.
- Walidator sprawdza, czy plik istnieje, ma rozsądny rozmiar i pole `credit`.

### Kolejność
- Etap 2: ekran pytania na TV od razu obsługuje opcjonalne `image`, żeby nie przerabiać go później.
- Etap 3 ✅: dwie kategorie: „🚩 Flagi” (`flagi`, `data/questions/flagi.json`) i „🗺️ Kontury państw” (`kontury`, `data/questions/kontury.json`). Flagi wszystkich 193 państw ONZ + Watykan (bez Palestyny i Kosowa, „bez polityki”) i 40 konturów państw bez spornych granic. Wszystko generuje `npm run build:images` (deterministycznie): flagi z pakietu `flag-icons` (rysunki MIT, same flagi to domena publiczna) zmniejszone przez svgo → `public/img/flags/`, kontury z `world-atlas` (Natural Earth, domena publiczna) → `public/img/kontury/`, polskie nazwy z `i18n-iso-countries` (CLDR, poprawki w `NAME_FIX`). Odwrotne pytania („Wskaż flagę: Chile”, `answerImages` z 4 flagami): nazwy pod flagami serwer wysyła dopiero przy odsłonięciu, a gracz zdalny ma flagi na przyciskach. Pole `group` łączy pytania o tę samą flagę w obie strony, więc nie trafiają do jednej gry. Błędne odpowiedzi: państwa z tego samego regionu, bez podobnych flag razem (grupy `LOOKALIKE`). Trudność: listy `EASY`/`MEDIUM` w skrypcie, reszta trudne. Pakiety są tylko w `devDependencies`.
- Województwa ✅: `npm run build:poland` (`scripts/build-poland.js`) robi 46 pytań do „Polski”: mapa Polski z zaznaczonym województwem (`public/img/wojewodztwa/`, granice Natural Earth 10m admin-1, wycinek w `scripts/data/`), stolica województwa i odwrotnie. Kujawsko-pomorskie i lubuskie: pytanie o siedzibę wojewody (Bydgoszcz, Gorzów Wlkp.), a siedziba sejmiku jest podchwytliwą błędną odpowiedzią.
- Sąsiedzi ✅: `npm run build:neighbours` (`scripts/build-neighbours.js`) robi 52 pytania do „Świata”: „Które z tych państw NIE ma granicy lądowej z …?” i „…ma granicę lądową z …?” (zawsze „lądowej”, bo granice morskie byłyby sporne). Granice z pakietu `world-countries`, sąsiedzi każdego z 31 państw sprawdzeni w jego artykule na pl.wikipedii (źródło pytania). Błędne odpowiedzi to najbliższe państwa bez wspólnej granicy, bez wysp i bez granic przez terytoria zamorskie (`OVERSEAS`). Pominięte państwa ze spornymi granicami.
- Stolice ✅: kategoria „🏛️ Stolice państw” (`stolice`, `data/questions/stolice.json`) generowana przez `npm run build:capitals` (`scripts/build-capitals.js`). Nazwy stolic i dopełniacz nazw państw („stolicą Polski”) pochodzą z urzędowego wykazu KSNG 2023 (`CAPITALS` w `scripts/countries.js`, źródło w polu `source`). Błędne odpowiedzi to stolice innych państw z regionu. Pominięte (`SKIP`): Izrael (polityka), Kiribati, Wyspy Marshalla, Tuvalu, Palau, Nauru (różne lub brak stolicy), Indonezja i Gwinea Równikowa (przenoszą stolicę) oraz państwa, których stolica nazywa się tak samo jak one. Przy kilku państwach ciekawostka o siedzibie rządu (z uwag KSNG). Pytania o stolice w innych kategoriach mają pole `group`, więc nie trafią do gry razem z tym samym pytaniem ze „Stolic”. Dane wspólne generatorów (regiony, nazwy, losowanie) są w `scripts/countries.js`.
- Mapy ✅: kategoria „📍 Mapy świata” (`mapy`, `data/questions/mapy.json`, 150 pytań „Jakie państwo zaznaczono na mapie?”) generowana przez `npm run build:maps` (`scripts/build-maps.js`). Mapa regionu w rzucie azymutalnym (Natural Earth, domena publiczna, `public/img/mapy/`): sam ląd bez granic innych państw, zaznaczone państwo na żółto, małe dodatkowo w kółku. Błędne odpowiedzi: 3 z 5 najbliższych państw. Pominięte państwa ze spornymi granicami (`SKIP`) i wyspy na otwartym oceanie bez lądu do orientacji. Mapy (też mapy województw) mają `noUncover: true`, więc nie trafiają do „Odsłaniania”.
- Etap 4 ✅: runda „🧩 Odsłanianie” (opis w „Rundy”).

## Kategorie (ok. 640 pytań na start, liczby podwojone na prośbę Tomasza)

| Kategoria | id | Liczba |
|---|---|---|
| Wiedza ogólna | ogolna | 80 |
| Polska (historia, geografia, ciekawostki) | polska | 80 + 46 o województwach (`polska-wojewodztwa.json`) |
| Świat i podróże | swiat | 73 + 52 o sąsiadach (`swiat-sasiedzi.json`) + 33 o rzekach, górach i jeziorach (`swiat-geografia.json`) |
| Muzyka | muzyka | 80 |
| Film i seriale | film | 80 |
| Sport | sport | 80 |
| Nauka i przyroda | nauka | 60 |
| Jedzenie i kuchnia | jedzenie | 50 |
| Technologia i gry | tech | 40 |
| Prawda czy fałsz? (dziwne, ale prawdziwe) | dziwne | 20 |
| Flagi (pytania obrazkowe) | flagi | 388 (194 „Jakiego państwa to flaga?” + 194 „Wskaż flagę: …”) |
| Kontury państw (pytania obrazkowe) | kontury | 40 |
| Stolice państw | stolice | 350 (175 „Jakie miasto jest stolicą…?” + 175 „Stolicą którego państwa jest…?”) |
| Mapy świata (pytania obrazkowe) | mapy | 150 („Jakie państwo zaznaczono na mapie?”) |
| Historia Polski | histpl | 60 (`historia-polski.json`, od chrztu do NATO) |
| Historia świata (podstawy) | histsw | 60 (`historia-swiata.json`, od piramid do rozpadu ZSRR) |
| Podstawy matematyki | matematyka | 30 |
| Podstawy biologii | biologia | 30 |
| Podstawy fizyki | fizyka | 30 |
| Podstawy chemii | chemia | 30 |
| Ortografia | ortografia | 30 („Która pisownia jest poprawna?”, źródło: słownik PWN `sjp.pwn.pl`; tylko pisownia, której nie zmieniła reforma ortografii 2026: ó/u, rz/ż, ch/h, ą/ę) |

Dla każdej kategorii mieszanka trudności: ok. 40% łatwe, 40% średnie, 20% trudne.

Na prośbę Tomasza Claude generuje **nowe paczki pytań** (np. „dodaj 50 pytań o filmy z lat 90.”) według tych samych zasad, ze sprawdzonymi źródłami, w osobnym pliku JSON do przejrzenia przed włączeniem.

## Etapy pracy

1. **Szkielet** ✅: Express + Socket.IO, pokoje z kodem, dołączanie z telefonu, lista graczy na TV. Wdrożenie na `quizz.tomg.com.pl` (nginx, certbot, systemd). Test na TV Bro.
2. **Podstawowa gra** ✅: runda „Rozgrzewka” i „Kto pierwszy”, odsłonięcie, ranking, host steruje z telefonu.
3. **Pytania** ✅: walidator (próbna paczka 20 pytań: `data/questions/probne.json`), pierwsze 600 pytań ze źródłami (paczkami po kategorii).
4. **Pozostałe rundy** ✅: złodziej, bomba, ryzyko, finał. Komentarze prowadzącego i dźwięki (`public/sfx.js`, Web Audio; host wyłącza je w lobby, zdalni gracze słyszą je na telefonie).
5. **Panel /admin** ✅: dodawanie i edycja pytań, import i eksport.
6. **Szlif** ✅: ponowne łączenie (odświeżenie, utrata sieci, przejęcie hosta po minucie), tryb solo (bez złodzieja i bomby, na podium podsumowanie: trafienia i najszybsza odpowiedź), podium z tytułami (też na telefonie gracza), symulacja pełnej gry z 8 telefonami bez błędów. Awatary w pokoju są unikalne. Na ekranie gry przyciski w rogu chowają się w trakcie gry (pokazuje je ruch myszy lub dotknięcie).

## Zasady dla Claude Code

- Małe kroki, każdy etap działa i jest wdrożony, zanim zaczniemy następny.
- Po każdej zmianie: krótko co zrobione i polecenia do wklejenia na serwerze.
- Nie commitować `.env` ani haseł.
- Gotowe i działające zmiany scalać do `main` (fast-forward) i wypychać, bez pytania. Wdrożenie na serwerze to `git pull` z `main`.
- Najpierw zapytaj, zanim zmienisz coś w nginx poza plikiem `quiz`.
