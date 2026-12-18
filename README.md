# Prometheus Target Manager

Middleware REST per la gestione dinamica dei target Prometheus tramite
`file_sd_configs`. L'applicazione espone un'API HTTP che consente di creare,
leggere, aggiornare ed eliminare target Prometheus. Ogni target viene salvato
come file JSON in una cartella condivisa con Prometheus, che la legge
automaticamente tramite gli eventi del file system.

## Funzionalità

* Creazione, aggiornamento e cancellazione di target in formato
`sd_config` tramite API REST
* Scrittura atomica: i file vengono scritti come `.tmp` e rinominati, per
evitare che Prometheus legga file parzialmente scritti
* Autenticazione opzionale tramite API key (header `Authorization: Bearer`)
* Validazione rigorosa dei payload: gli `id` devono essere alfanumerici, le
etichette devono essere stringhe, i campi non previsti vengono ignorati
* Documentazione interattiva degli endpoint tramite Swagger UI su `/api-docs`

## Architettura

Il sistema è composto da due servizi:

* **target-manager**: applicazione Deno/Express che espone l'API e scrive i
file JSON dei target
* **Prometheus**: configurato con `file_sd_configs` che puntano alla cartella
condivisa (`sd_targets`). I file vengono visti immediatamente tramite gli eventi del file system

I due servizi condividono un volume Docker: il target-manager vi scrive,
Prometheus lo legge in sola lettura.

## Endpoint

|Metodo|Percorso|Descrizione|
|-|-|-|
|GET|`/list`|Elenco degli id dei target attivi|
|GET|`/target/:id`|Contenuto JSON del target indicato da `id`|
|POST|`/target/`|Crea o sovrascrive un singolo target|
|DELETE|`/target/:id`|Elimina il target indicato da `id`|
|POST|`/targets/multi`|Operazioni batch di creazione e cancellazione|
|GET|`/api-docs`|Documentazione Swagger UI. Non richiede autenticazione|

### GET /list

Restituisce un array di stringhe con gli id dei target presenti.

### GET /target/:id

Restituisce il contenuto puro del file JSON del target (array con un solo
elemento nel formato `sd_config`). Errore 400 se il target non esiste o
se `id` non è alfanumerico.

### POST /target/

Crea o sovrascrive un singolo target. Il body deve essere un oggetto (non un
array) con i campi:

```json
{
  "id": "node01",
  "targets": ["192.168.1.10:9100"],
  "labels": { "env": "production" }
}
```

* `id`: identificativo alfanumerico obbligatorio; se già esistente, il target
viene sovrascritto
* `targets`: array di endpoint, almeno uno obbligatorio
* `labels`: oggetto chiave-valore con soli valori stringa, può essere vuoto
`{}`; supporta le meta-label (es. `__metrics_path__`)
* Ogni altro campo viene ignorato e non salvato

### DELETE /target/:id

Elimina il file del target indicato da `id`.

### POST /targets/multi

Accetta un array JSON con operazioni miste. Ogni elemento è a scelta:

* un target nel formato di `POST /target/`;
* una cancellazione, nel formato:

```json
{ "id": "node02", "delete": "ConfirmDeletion" }
```

Il campo `delete` deve contenere esattamente la stringa `ConfirmDeletion`,
altrimenti l'operazione viene rifiutata. La risposta riporta il riepilogo di
target aggiunti, aggiornati ed eliminati, oppure l'elenco dei fallimenti.

### Codici di risposta

* `200` / `201`: operazione completata
* `400`: payload non valido o target non trovato
* `401`: API key assente o errata (se l'autenticazione è abilitata)
* `404`: percorso non trovato
* `500`: errore interno del server

## Installazione 

Il repository include un `docker-compose.yml` che avvia sia il target-manager
sia Prometheus

1. Creare un file `.env` con le variabili desiderate (vedi .env.example)
2. Avviare i servizi:

```bash
docker compose up -d --build
```

Il servizio risponde su `http://localhost:9089/` e la
documentazione è disponibile su `http://localhost:9089/api-docs`.

## Configurazione

Tutte le impostazioni sono passate tramite variabili d'ambiente (esempio file: .env.example)

|Variabile|Predefinito|Descrizione|
|-|-|-|
|`PORT`|`9089`|Porta di ascolto del target-manager|
|`TARGETS_PATH`|`/etc/prometheus/targets`|Cartella in cui vengono scritti i file dei target. (dentro il docker)|
|`API_KEY`|non impostata|Se impostata, abilita l'autenticazione Bearer|
|`PROMETHEUS_PORT`|`9090`|Porta esposta da Prometheus|
|`PROMETHEUS_YML`|./prometheus.yml|Percorso del file di configurazione di Prometheus (locale, dalla cartella del file `docker-compose.yml`)|


#### Licenza

Progetto rilasciato sotto licenza **GNU Affero General Public License v3.0 (AGPL-3.0)**

