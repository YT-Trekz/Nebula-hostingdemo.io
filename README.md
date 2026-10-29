# Nebula lokale bot-hostingdemo

Deze demo biedt accountregistratie, inloggen en botbeheer op je eigen Windows-pc. Gebruikers, bots en activiteit worden opgeslagen in `data/nebula.sqlite`.

## Starten

1. Installeer Node.js 22.13 of nieuwer.
2. Dubbelklik op `start.bat` in deze map.
3. Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in je browser.
4. Kies **Account aanmaken** en gebruik een wachtwoord van minimaal 12 tekens.

Je kunt ook in PowerShell vanuit deze map `node server.js` uitvoeren. Stop de server met `Ctrl+C`.

## Wat werkt

- Registreren, inloggen en uitloggen met wachtwoorden die met scrypt worden gehasht.
- Sessies met een `HttpOnly`-cookie, CSRF-controle en beperkte inlogpogingen.
- Per bot: bestanden uploaden (ook slepen), bekijken, bewerken, nieuw aanmaken en verwijderen (max 1 MB per bestand).
- Bots echt starten, stoppen en herstarten (Node.js en Python 3), met live console, startbestand en omgevingsvariabelen.
- Abonnementen (Gratis, Starter, Pro) met echte limieten voor bots, actieve bots en opslag. Betalen is gesimuleerd: er wordt niets afgerekend.
- Instellingen: wachtwoord wijzigen. Activiteit blijft bewaard tussen herstarts.

## Belangrijk: bots zijn niet afgeschermd

Bots draaien als gewone processen op deze pc, met jouw Windows-rechten en zonder sandbox. Voer alleen code uit die je vertrouwt. Starten werkt alleen als de server op `127.0.0.1` luistert; zet poort 3000 nooit open naar het internet. Python-bots gebruiken de Python 3 die op je pc staat (`py -3` of `python`). Alle bots worden gestopt als de server stopt. Echte hosting voor andere gebruikers vereist containers, resource-limieten en extra beveiliging.

De server gebruikt alleen ingebouwde Node.js-modules en vereist geen `npm install`.
