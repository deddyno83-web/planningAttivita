# Gestionale collaborazione Creact

Piccola applicazione web per gestire la collaborazione tra l'amministratore e Creact: clienti, preventivi, contratti/sviluppi, costi mensili e rinnovi, note e allegati condivisi, riepilogo economico personale (solo amministratore) ed esportazione Excel.

- **Frontend**: React 19 + TypeScript + Vite, Tailwind CSS 4, componenti in stile shadcn/ui su Radix UI, icone Lucide. Pubblicato come sito statico su **GitHub Pages** tramite GitHub Actions.
- **Backend**: **Supabase** (login Google, PostgreSQL con Row Level Security, storage privato). Nessun server applicativo da mantenere.
- **Lingua e formati**: interfaccia in italiano, importi in euro, date gg/mm/aaaa (fuso Europe/Rome).

> “Contratto” indica una scheda gestionale, non un documento firmato né legalmente valido. Le scadenze dei rinnovi non indicano pagamenti avvenuti e nessun indicatore rappresenta utile, margine o incassato.

---

## Indice

1. [Architettura e sicurezza](#1-architettura-e-sicurezza)
2. [Modello dati](#2-modello-dati)
3. [Matrice dei permessi](#3-matrice-dei-permessi)
4. [Regole di calcolo e rinnovi](#4-regole-di-calcolo-e-rinnovi)
5. [Configurazione Supabase](#5-configurazione-supabase)
6. [Configurazione Google OAuth](#6-configurazione-google-oauth)
7. [Autorizzare i due account](#7-autorizzare-i-due-account)
8. [Avvio in locale](#8-avvio-in-locale)
9. [Pubblicazione su GitHub Pages](#9-pubblicazione-su-github-pages)
10. [Limiti dei piani gratuiti e costi](#10-limiti-dei-piani-gratuiti-e-costi)
11. [Backup e ripristino](#11-backup-e-ripristino)
12. [Test](#12-test)
13. [Assunzioni e scelte](#13-assunzioni-e-scelte)

---

## 1. Architettura e sicurezza

```
Browser (React SPA su GitHub Pages)
   │  chiave pubblica "anon" + token JWT dell'utente Google
   ▼
Supabase ── Auth (solo Google) ── PostgreSQL (RLS) ── Storage privato "allegati"
```

- Il browser usa solo la **chiave pubblica anon/publishable**. La chiave `service_role` non compare mai nel frontend né nel repository.
- Tutte le autorizzazioni sono applicate **nel database** (RLS e grant) e **nello storage** (policy su `storage.objects`), non solo nascondendo pulsanti.
- Gli **importi personali** dell'amministratore stanno in tabelle separate (`quote_private`, `contract_private`, `monthly_private`) leggibili e scrivibili solo dall'admin. Il browser di Creact non le interroga mai e, se ci provasse via API, riceverebbe zero righe.
- La **cronologia condivisa** registra solo i nomi dei campi operativi modificati; le variazioni degli importi personali finiscono in una cronologia separata visibile solo all'admin.
- La **conversione** preventivo → contratto e la **duplicazione** avvengono in funzioni del database: copiano anche gli importi personali senza mai restituirli a chi le invoca.
- Gli allegati stanno in un bucket **privato**; si aprono con **URL firmati validi 60 secondi**.
- **Concorrenza**: ogni record ha una colonna `version`; il salvataggio riesce solo se la versione è quella caricata, altrimenti l'app chiede di ricaricare (nessuna sovrascrittura silenziosa).
- Routing con **hash** (`/#/preventivi`): refresh e link diretti funzionano sotto `/nome-repository/` senza regole server.

Struttura del codice:

```
supabase/migrations/   schema, RLS, funzioni, storage, hook di registrazione
supabase/authorize-users.sql   modello per autorizzare i due account
supabase/tests/        test di sicurezza su PostgreSQL locale
supabase/seed-demo.sql dati dimostrativi FACOLTATIVI (solo progetto di prova)
src/lib/               logica pura: conteggi, rinnovi, export, formati, API
src/components/        UI, moduli, pannelli note/allegati/cronologia
src/pages/             pagine
scripts/               backup e ripristino allegati
.github/workflows/     test + deploy su GitHub Pages
```

## 2. Modello dati

| Tabella | Contenuto |
|---|---|
| `app_users` | email autorizzate e ruolo (`admin` / `creact`). Modificabile solo da SQL Editor. Un solo admin. |
| `clients` | nome/ragione sociale (obbligatorio), referente, email, telefono, note |
| `quotes` | codice `PRV-AAAA-NNNN`, cliente, titolo, descrizione, proposta, stato, importo Creact, condizioni e canone mensile proposti Creact |
| `quote_private` | importo preventivato mio, canone mensile proposto mio (solo admin) |
| `contracts` | codice `CTR-AAAA-NNNN`, cliente, preventivo di origine (unico), titolo, descrizione, condizioni, date accettazione/inizio/fine, stato, importi concordato e finale Creact |
| `contract_private` | importi concordato e finale miei (solo admin) |
| `monthly_items` | contratto, servizio, inizio, giorno di rinnovo, fine, importo mensile Creact, stato, note |
| `monthly_private` | importo mensile mio (solo admin) |
| `notes` | note su preventivo **o** contratto, autore, data, indicatore “modificata” |
| `attachments` | metadati dei file (nome, tipo, dimensione, autore) |
| `activity_log` | cronologia operativa condivisa |
| `private_activity_log` | cronologia degli importi personali (solo admin) |

Tutti gli importi sono `numeric(12,2)` **nullable**: vuoto = “non definito”, distinto da 0.

## 3. Matrice dei permessi

| Azione | Admin | Creact | Altro account Google |
|---|---|---|---|
| Leggere/creare/modificare clienti, preventivi, contratti, voci mensili | ✅ | ✅ | ❌ |
| Importi Creact | ✅ | ✅ | ❌ |
| Importi personali, riepilogo economico, cronologia privata | ✅ | ❌ (nemmeno via API) | ❌ |
| Eliminazione definitiva di clienti, preventivi, contratti, voci mensili | ✅ | ❌ (usa gli stati: archiviato, chiuso, terminato) | ❌ |
| Convertire un preventivo accettato / duplicare | ✅ | ✅ | ❌ |
| Aggiungere note | ✅ | ✅ | ❌ |
| Modificare/eliminare note | solo le proprie | solo le proprie | ❌ |
| Caricare e scaricare allegati | ✅ | ✅ | ❌ |
| Rimuovere allegati | tutti | solo i propri | ❌ |
| Modificare ruoli/account | solo da SQL Editor | ❌ | ❌ |
| Esportare Excel | tutti i fogli + riepilogo | fogli operativi senza importi personali | ❌ |

Il ruolo è calcolato dal database confrontando l'utente autenticato (`auth.users`, email confermata, provider Google) con `app_users`. Un account con la stessa email ma creato con un altro provider non ottiene alcun ruolo.

## 4. Regole di calcolo e rinnovi

Ogni indicatore è mostrato **separatamente** per Creact e per l'admin. Gli importi non definiti **non** sono trattati come zero: sono esclusi dalla somma e segnalati (“2 importi non definiti esclusi”). Importi una tantum e mensili non vengono mai sommati nello stesso indicatore.

| Indicatore | Formula |
|---|---|
| Preventivi da accettare | stato Bozza o Inviato; somma degli importi preventivati. Un preventivo accettato/convertito esce da qui e vive solo nel contratto, quindi **non viene contato due volte**. |
| Contratti attivi | stato Attivo (lavoro in corso o con canone mensile); somma degli importi **concordati**. |
| Contratti chiusi | stato Chiuso (una tantum concluso); importo **finale** se indicato, altrimenti concordato. |
| Totale mensile attivo | voci in stato Attivo con inizio ≤ oggi e fine assente o ≥ oggi. Voci Terminate e canoni proposti nei preventivi esclusi. |
| Proiezione 12 mesi (**stima**) | per ogni voce Attiva: importo mensile × numero di scadenze nei prossimi 12 mesi, rispettando inizio e fine. |
| Rinnovi prossimi 30 giorni | prossima scadenza delle voci Attive tra oggi e oggi + 30. |

**Filtro periodo**: preventivi per *data di creazione*, contratti per *data di accettazione* (se assente, data di creazione). Le voci mensili si riferiscono sempre alla data odierna.

**Rinnovi a fine mese**: ogni voce si rinnova nel “giorno di rinnovo” di ogni mese. Se il mese è più corto, la scadenza cade nell'**ultimo giorno del mese**, poi si torna al giorno originale. Esempio giorno 31: 31/01, 28/02 (29/02 negli anni bisestili), 31/03, 30/04, 31/05… La prima scadenza è la prima occorrenza uguale o successiva alla data di inizio; nessuna scadenza dopo la data di fine.

**Conversione preventivo → contratto**: solo da stato Accettato, al massimo una volta (vincolo `unique` + lock della riga). Il preventivo resta invariato e collegato; concordati precompilati dai preventivati (modificabili), finali vuoti. Note e allegati del preventivo restano sul preventivo e si consultano dalla scheda del contratto (scheda “Dal preventivo”). Se il preventivo ha condizioni o canoni mensili proposti, viene creata una voce mensile **Attiva** e il contratto resta **Attivo**; altrimenti è una tantum e il contratto nasce **Chiuso** (si segna il concordato e, quando arriva, il saldo).

## 5. Configurazione Supabase

1. Crea un account su [supabase.com](https://supabase.com) e un **nuovo progetto** (regione europea consigliata, es. Frankfurt). Annota la password del database.
2. **SQL Editor** → esegui, **in ordine**, i file di `supabase/migrations/`:
   1. `20261209120000_schema.sql`
   2. `20261209120100_storage.sql`
   3. `20261209120200_signup_hook.sql`

   In alternativa, con la [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase link --project-ref <ref>` e `supabase db push`.
3. **Authentication → Sign In / Providers**:
   - abilita **Google** (vedi sezione 6);
   - **disabilita Email** (e ogni altro provider), così l'unico accesso possibile è Google.
4. **Authentication → Hooks** (consigliato): aggiungi l'hook **Before User Created** di tipo *Postgres* con funzione `public.hook_before_user_created`. Blocca la creazione dell'account per email non autorizzate (le policy RLS proteggono comunque i dati anche senza hook).
5. **Authentication → URL Configuration**:
   - *Site URL*: l'URL di produzione, es. `https://<utente>.github.io/<repository>/`
   - *Redirect URLs*: aggiungi l'URL di produzione **identico** (con la barra finale) e `http://localhost:5173/` per lo sviluppo.
6. **Project Settings → API / API Keys**: copia *Project URL* e la chiave **anon / publishable**. Non usare mai la chiave *service_role / secret* nel frontend.
7. Esegui `supabase/authorize-users.sql` (sezione 7).

Lo storage `allegati` viene creato dalla migrazione come **privato**, con limite **10 MB** per file e tipi ammessi: PDF, JPEG, PNG, WebP, GIF, Word (doc/docx), Excel (xls/xlsx), PowerPoint (ppt/pptx), ODT, ODS, TXT.

## 6. Configurazione Google OAuth

Riferimento: [Supabase – Login with Google](https://supabase.com/docs/guides/auth/social-login/auth-google).

1. [Google Cloud Console](https://console.cloud.google.com/) → crea (o scegli) un progetto.
2. **Google Auth Platform → Branding**: nome app, email di supporto.
3. **Audience**: tipo *External*. Finché l'app è in stato *Testing* possono accedere solo gli utenti di test: aggiungi le **due email** autorizzate. In alternativa pubblica l'app: con i soli scope di base (email, profilo, openid) normalmente non serve la verifica, ma verifica le indicazioni della console al momento della pubblicazione.
4. **Data Access**: scope `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`.
5. **Clients → Create client → Web application**:
   - *Authorized JavaScript origins*: `https://<utente>.github.io` e `http://localhost:5173`
   - *Authorized redirect URIs*: l'URL di callback mostrato da Supabase nella pagina del provider Google (formato `https://<ref>.supabase.co/auth/v1/callback`).
6. Copia *Client ID* e *Client Secret* in Supabase → Authentication → Providers → Google. Il Client Secret resta solo in Supabase, mai nel repository.

Flusso: l'app chiama `signInWithOAuth` con `redirectTo` = URL dell'app (locale o produzione, calcolato automaticamente dal base path); Supabase riporta l'utente con un codice PKCE che viene scambiato per la sessione.

## 7. Autorizzare i due account

1. Apri `supabase/authorize-users.sql`, sostituisci i segnaposto `EMAIL_AMMINISTRATORE@gmail.com` e `EMAIL_CREACT@gmail.com` con le email Google reali (in minuscolo) e i nomi visualizzati.
2. Eseguilo nel **SQL Editor** di Supabase. **Non salvare** la versione compilata nel repository.
3. I due utenti possono ora accedere con “Accedi con Google”. Qualsiasi altro account vede la pagina “Accesso non autorizzato” (o viene bloccato dall'hook) e non può leggere né modificare nulla.

### Collaboratori e altri utenti (dall'app)

Pagina **Utenti e collaboratori** (solo admin):
- **Collaboratori**: aziende o persone con cui lavori (Creact è il predefinito). Ogni cliente, preventivo e contratto è condiviso con un collaboratore oppure è **Solo mio** (visibile solo all'admin). Si sceglie nel modulo con “Condiviso con”.
- **Utenti**: aggiungi l'indirizzo Google, il nome e il collaboratore. L'utente vede e modifica solo i record del suo collaboratore (con voci mensili, note, allegati e cronologia), mai gli importi personali. Il database lo impone (RLS, storage e funzioni), non solo l'interfaccia.
- Finché l'app Google OAuth è “in test”, aggiungi lo stesso indirizzo anche tra gli **Utenti di prova** in Google Cloud.
- Nessuno può diventare admin o cambiare il proprio ruolo dall'app.

## 8. Avvio in locale

Requisiti: Node.js 22 o superiore.

```bash
npm ci
cp .env.example .env.local      # inserisci URL e chiave anon del progetto
npm run dev                     # http://localhost:5173/
```

Altri comandi:

```bash
npm run typecheck   # controllo TypeScript
npm test            # test unitari (conteggi, rinnovi, export, formati)
npm run test:db     # test RLS su PostgreSQL locale (richiede i binari di PostgreSQL 15+)
npm run build       # build di produzione in dist/
```

Per provare con dati fittizi usa **un progetto Supabase separato** ed esegui `supabase/seed-demo.sql`: lo script rifiuta di partire se trova dati non demo.

## 9. Pubblicazione su GitHub Pages

Il repository deve essere **pubblico** con GitHub Free (Pages su repo privati richiede un piano a pagamento). Il codice non contiene dati né segreti: la chiave anon è pubblica per progetto, la protezione è nel database.

1. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables**: crea `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. Ogni push su `main` esegue `.github/workflows/deploy.yml`: typecheck, test unitari, test database, build con base path `/<nome-repository>/`, deploy.
4. L'URL pubblicato (es. `https://<utente>.github.io/<repository>/`) va inserito in Supabase (*Site URL* e *Redirect URLs*) e la sua origine in Google (*Authorized JavaScript origins*).

## 10. Limiti dei piani gratuiti e costi

Verificati sulla documentazione ufficiale il 9 dicembre 2026; possono cambiare, controlla le pagine indicate.

**Supabase Free** ([prezzi](https://supabase.com/pricing)):
- database 500 MB per progetto, storage file 1 GB, upload massimo 50 MB per file, egress 5 GB, 50.000 utenti attivi mensili, 2 progetti attivi;
- **i progetti gratuiti vengono messi in pausa dopo 1 settimana di inattività** (si riattivano dalla dashboard);
- **nessun backup automatico** né point-in-time recovery: vedi sezione 11;
- la pagina prezzi non specifica se serve una carta di credito per il piano Free;
- il piano Pro parte da 25 USD/mese (backup giornalieri conservati 7 giorni, nessuna pausa).

**GitHub Pages** ([limiti](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)):
- gratuito su repository **pubblici** con GitHub Free; sito max 1 GB; banda “soft” 100 GB/mese; deploy max 10 minuti;
- non è pensato per SaaS commerciali o transazioni sensibili: qui serve solo il frontend statico, i dati restano su Supabase.

**Google OAuth**: nessun costo per il login Google con scope di base.

Non c'è gratuità illimitata: superando i limiti (o per avere backup automatici) serve un piano a pagamento.

## 11. Backup e ripristino

### Dall'app (consigliato)

Pagina **Opzioni e backup** (solo admin, controllo anche nel database: `admin_backup()` rifiuta chiunque altro):

- **Scarica backup ora**: un .zip con `dati.json` (tutte le tabelle, anche importi riservati e utenti), `ripristino.sql`,
  `allegati/` e `LEGGIMI.txt`;
- **backup automatico**: alla prima apertura del giorno l'app scarica il backup nei Download (di default sui computer, non sui telefoni);
- **copia notturna cifrata** (`.github/workflows/backup.yml`, ogni notte): crea lo stesso .zip, lo cifra (AES-256-GCM, chiave da
  password con PBKDF2) e lo conserva 30 giorni tra gli artifact di GitHub Actions. Il repository è pubblico, quindi si carica
  **solo il file cifrato**. Servono due segreti del repository (Settings › Secrets and variables › Actions › Secrets):
  `SUPABASE_SERVICE_ROLE_KEY` e `BACKUP_PASSWORD` (almeno 12 caratteri, da conservare: senza password il backup non si apre).
  Si decifra dalla stessa pagina, nel browser (**Apri un backup cifrato**).

Ripristino: progetto Supabase nuovo → migrazioni → incolla `ripristino.sql` nell'SQL Editor → `node scripts/ripristina-allegati.mjs ./allegati`.
La procedura è verificata da `npm run test:db` (backup dall'app, ripristino su database nuovo, confronto dei dati).

### Da riga di comando

Sul piano Free i backup sono **a carico tuo**. Consigliato: settimanale e prima di modifiche importanti. Conserva i backup fuori dal repository (la cartella `backup/` è già ignorata da git) e in un luogo protetto: contengono dati riservati.

#### Database

Copia la stringa di connessione da Supabase (**Connect → Session pooler**) e usa `pg_dump` di versione uguale o superiore a quella del server:

```bash
export DB_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres'
# dati delle tabelle applicative (lo schema è nelle migrazioni)
pg_dump "$DB_URL" --schema=public --data-only -Fc -f backup/db-$(date +%F).dump
```

Ripristino su un **progetto nuovo e vuoto** (o dopo aver svuotato le tabelle):

1. esegui le tre migrazioni di `supabase/migrations/` (sezione 5) e riconfigura provider Google, hook e URL;
2. ripristina i dati in **modalità ripristino**, che impedisce ai trigger di rigenerare codici, autori, versioni e cronologia:

```bash
export NEW_DB_URL='postgresql://...nuovo progetto...'
{ echo "set app.restore = on;"; pg_restore --data-only --no-owner -f - backup/db-AAAA-MM-GG.dump; } \
  | psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 --single-transaction
```

La tabella `app_users` è inclusa nel backup, quindi gli account autorizzati vengono ripristinati. La modalità ripristino vale solo per connessioni dirette senza utente applicativo: le richieste dall'app non possono attivarla. Questa procedura è verificata automaticamente da `npm run test:db` (backup, ripristino su un database nuovo e confronto dei dati).

Nota: gli identificativi degli utenti (`auth.users`) appartengono al progetto. Su un progetto nuovo i due utenti ottengono nuovi id al primo accesso: i dati restano intatti, ma autori di note e modifiche precedenti appariranno come “Utente”. Per conservarli esegui anche un dump della tabella `auth.users` (`pg_dump "$DB_URL" -t auth.users --data-only`) e ripristinalo prima del primo accesso.

#### Allegati

Gli script usano la chiave **service_role** solo dal tuo computer, tramite variabili d'ambiente temporanee (mai salvarla in file):

```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<chiave> \
  node scripts/backup-allegati.mjs ./backup/allegati-$(date +%F)

SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
  node scripts/ripristina-allegati.mjs ./backup/allegati-AAAA-MM-GG
```

Ripristina prima il database, poi gli allegati: i percorsi dei file contengono gli id dei preventivi/contratti.

## 12. Test

| Verifica | Dove | Stato |
|---|---|---|
| Account Google estraneo: nessuna lettura/scrittura su tabelle, storage, RPC | `supabase/tests/rls_tests.sql` | eseguito su PostgreSQL 16 con mock di Supabase |
| Creact non legge né modifica importi personali, anche via API; non modifica ruoli; non elimina | idem | eseguito |
| Stessa email dell'admin con provider diverso da Google: nessun accesso | idem | eseguito |
| Conversione: solo da Accettato, una sola volta, importi personali copiati senza esporli, preventivo invariato | idem | eseguito |
| Note: autore non falsificabile, ognuno modifica solo le proprie | idem | eseguito |
| Allegati: upload solo su record esistenti, rimozione solo propria (admin tutte) | idem | eseguito |
| Concorrenza: aggiornamento con versione obsoleta non ha effetto | idem | eseguito |
| Backup e ripristino dati con confronto | `supabase/tests/run-db-tests.sh` | eseguito |
| Conteggi dashboard (doppi conteggi, mancanti ≠ zero, una tantum vs mensili, filtri periodo) | `src/lib/metrics.test.ts` | eseguito |
| Rinnovi a fine mese, anni bisestili, inizio/fine | `src/lib/renewals.test.ts` | eseguito |
| Export: .xlsx reale, nessuna formula, Creact senza colonne/valori personali né riepilogo | `src/lib/export.test.ts` | eseguito |

Il mock (`supabase/tests/mock_supabase.sql`) riproduce ruoli, `auth.uid()`, `auth.users` e `storage.objects`; il comportamento sul servizio Supabase reale (login Google, API REST, storage) va confermato dopo la configurazione con una prova manuale: accesso con i due account e con un terzo account, verifica che Creact non veda importi personali, upload/download di un allegato.

## 13. Assunzioni e scelte

- Un solo amministratore; ruoli gestiti solo da SQL.
- Eliminazioni definitive riservate all'admin; Creact usa gli stati.
- Contratti: solo Attivo o Chiuso. Voci mensili: solo Attivo o Terminato (con data di fine).
- Rinnovo nei mesi corti all'ultimo giorno del mese.
- Le condizioni mensili di un preventivo diventano, alla conversione, una voce Attiva.
- “Saldato a me da Creact” (con data) è un campo riservato all'admin del contratto; il report “Il mio report” mostra la tua parte per mese, per anno e in totale.
- Allegati fino a 10 MB (limite configurabile nel bucket, massimo 50 MB sul piano Free).
- Export Excel con la libreria [write-excel-file](https://www.npmjs.com/package/write-excel-file) (MIT): i testi sono sempre celle di testo, mai formule.
- Nessuna fatturazione, pagamento o firma digitale.

## Conti con Creact (foglio Google, solo admin)

La pagina **Conti con Creact** legge in tempo reale la scheda `2026` di un foglio Google dell'amministratore.
Blocchi riconosciuti dall'intestazione in riga 1: `DATA | COSTO | Descrizione` (fatture, +), ogni `Nome | COSTO`
(+, oppure − se il nome contiene "macchina"), `SALDATO | Data | Descrizione` (−). Le righe "ANNO …" sono il riporto
dell'anno precedente e sono incluse. Nessun nome o dato del foglio è nel codice.

- Il foglio è letto e scritto **dal browser dell'admin** con il suo account Google (OAuth, ambito
  `spreadsheets`). Nessun segreto nel frontend, nessuna copia dei dati su Supabase.
- Il token Google (valido circa 1 ora) resta nel browser fino alla scadenza e viene cancellato con "Esci";
  dopo la scadenza basta un clic su "Riconnetti Google". Un rinnovo senza clic richiederebbe un server.
- **Aggiungi riga** scrive nella prima riga libera della voce sopra la riga TOTALE; se la voce è piena
  inserisce una riga sopra TOTALE e allarga le somme `X2:X<riga prima>` della riga TOTALE.
  Dopo ogni lettura il totale calcolato è confrontato con la riga DIFFERENZA del foglio.
- **Saldata / Da saldare**: ogni riga delle Fatture (esclusi i riporti "ANNO …") ha un promemoria; finché non è saldata
  la riga è rossa. Non entra in nessun totale e non viene scritto nel foglio: è una riga `ledger_paid_<impronta>` in
  `admin_settings` (solo admin), senza importi né descrizioni. Se data, importo o descrizione cambiano nel foglio, la
  fattura torna "da saldare".
- Il link del foglio è salvato nella tabella `admin_settings`, leggibile solo dall'admin (RLS).
- Il file deve essere un **Foglio Google** (non un .xlsx caricato su Drive): in caso, *File › Salva come Fogli Google*.
- Configurazione: API Google Sheets abilitata nel progetto Google Cloud, ambito `spreadsheets` in *Accesso ai dati*,
  variabile di repository `VITE_GOOGLE_CLIENT_ID` (Client ID OAuth web, pubblico).

