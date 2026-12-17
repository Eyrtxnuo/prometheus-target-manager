// @deno-types="npm:@types/express"
import express, { type Request, type Response, type NextFunction } from 'express';
import settings from './settings.ts'
import { DELETE_SAFE_WORD, ParseError, type DeleteFormat, type EntryFormat, type TargetFormat } from './types.ts';
import { createPrometheusTargets, createSingleTarget, deleteTargetById, getExistingTargets, readTargetById } from './target-manager.ts';
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./swagger.ts";

const app = express();
const PORT = settings.PORT;

//Swagger
console.log(JSON.stringify(swaggerSpec, null, 2));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// MIDDLEWARE AUTH, se apikey non è impostata, verifica Authorization bearer, se diversa blocca l'accesso a tutto. Swagger rimane accessibile.
app.use((req: Request, res: Response, next: NextFunction) => {
  if(settings.API_KEY===null)return next();

  const auth = req.headers.authorization
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ message: 'Unauthorized' });
  const token = auth.slice(7).trim(); // remove "Bearer " prefix

  if(token === settings.API_KEY)return next();
  return res.status(401).json({ message: 'Unauthorized' });
})

// Middleware che forza gli header per rispondere in JSON
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.type('json');
  next();
})
app.use(express.json()); // Middleware Parser JSON
app.use(express.urlencoded()); // Middleware Parser url, per /target/:id

// Route radice, risponde un messaggio fisso per dimostrare che è funzionante
app.get('/', (_req: Request, res: Response) => {
  res.json({ message: 'Hi' });
});

/** Route per ottenere l'elenco dei target attivi, viene ritornato l'elenco di id.
 *
 * @openapi
 * /list:
 *   get:
 *     summary: Risponde con l'elenco di tutti i target attivi
 *     description: Ritorna un array di id, che identificano i target attivi. i dettagli dei target si possono ottenere facendo una ulteriore richiesta a /target/:id. 

 *     responses:
 *       200:
 *         description: Array degli id target
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: string
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       500:
 *         description: Errore del server, qualcosa è andato storto, probabilmente la configurazione dei permessi di lettura.
 */
app.get('/list', (_: Request, res: Response) => {
  res.send(getExistingTargets());
});


/** Route getter dei target
 * usa il segmento :id come identificativo alfanumerico per leggere il target, ritorna il contenuto puro del file json.
 * (il file json è un array di oggetti, e avrà sempre un solo elemento)
 *
 * @openapi
 * /target/{id}:
 *   get:
 *     summary: Recupera un target tramite ID
 *     description: Usa il segmento `id` come identificativo alfanumerico per leggere e restituire il contenuto puro del file JSON del target.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Identificativo alfanumerico del target
 *         schema:
 *           type: string
 *           pattern: '^[a-zA-Z0-9]+$'
 *     responses:
 *       200:
 *         description: Contenuto puro del file JSON (array contenente sempre un solo oggetto)
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               minItems: 1
 *               maxItems: 1
 *               items:
 *                 type: object
 *       400:
 *         description: Errore di parsing oppure Target non trovato
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
app.get('/target/:id', async (req: Request, res: Response) => {
  const id = req.params.id;
  if (typeof id !== "string") throw new ParseError("Id needs to be a string");
  res.send(await readTargetById(id));
});

/** 
 * Route per aggiungere un target
 * Il body della richiesta deve essere un target di prometheus (formato json dei file_sd_config) singolo.
 * NON deve essere in un array. L'oggetto della richiesta deve avere:
 * {
 *    "id":"alfanumerico",
 *    "targets" : [
 *          "array di endpoint",
 *          "devono essere stringhe",
 *          "necessita almeno un endpoint"
 *    ],
 *    "labels" : {
 *        "deve esistere":"ma può essere un oggetto vuoto{}",
 *        "accetta solo":"stringhe",
 *        "supporta le":"meta label",
 *        "__metrics_path__": "/esempio/per/cambiare/path"
 *    },
 *    "qualunque altro campo":"verrà ignorato e non aggiunto al file JSON"
 * }
 * inviare un id già usato comporterà la sovrascrittura del target vecchio.
 * 
 * @openapi
 * /target/:
 *   post:
 *     summary: Aggiunge o sovrascrive un target Prometheus
 *     description: >
 *       Crea un singolo target in formato `file_sd_config` (non racchiuso in un array).
 *       Inviare un `id` già esistente sovrascrive il target precedente.
 *       Qualunque campo aggiuntivo non previsto viene ignorato e non salvato nel file JSON.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - id
 *               - targets
 *               - labels
 *             properties:
 *               id:
 *                 type: string
 *                 pattern: '^[a-zA-Z0-9]+$'
 *                 description: Identificativo alfanumerico del target
 *                 example: node01
 *               targets:
 *                 type: array
 *                 minItems: 1
 *                 description: Array di endpoint (almeno uno obbligatorio)
 *                 items:
 *                   type: string
 *                 example:
 *                   - "192.168.1.10:9100"
 *               labels:
 *                 type: object
 *                 description: Oggetto di label chiave-valore (solo stringhe, può essere vuoto `{}`). Supporta le meta-label.
 *                 additionalProperties:
 *                   type: string
 *                 example:
 *                   env: production
 *                   __metrics_path__: /esempio/per/cambiare/path
 *     responses:
 *       200:
 *         description: Target creato o sovrascritto con successo
 *       400:
 *         description: Payload non valido
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       500:
 *         description: Errore del server 
 */
app.post('/target/', async (req: Request, res: Response) => {
  const entry = parseTargetEntry(req.body);
  if(entry.type == "Delete" || entry.type !== "Target"){
    throw new ParseError("Parse exception");
  }
  await createSingleTarget(entry as TargetFormat);
  res.send('{"status": "Ok", "message":"Target created succesfully"}');
});

/** Route delete dei target
 * usa il segmento :id come identificativo alfanumerico per cancellare il target.
 * 
 * @openapi
 * /target/{id}:
 *   delete:
 *     summary: Cancella un target tramite ID
 *     description: Usa il segmento `id` come identificativo alfanumerico per eliminare il target corrispondente.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Identificativo alfanumerico del target da eliminare
 *         schema:
 *           type: string
 *           pattern: '^[a-zA-Z0-9]+$'
 *     responses:
 *       200:
 *         description: Target eliminato con successo
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         description: Payload non valido
 *       500:
 *         description: Errore del server 
 */
app.delete('/target/:id', async (req: Request, res: Response) => {
  const id = req.params.id;
  if (typeof id !== "string") throw new ParseError("Id needs to be a string");
  await deleteTargetById(id);
  res.send('{"status": "Ok", "message":"Target deleted succesfully"}');
});

/** Route per gestire più target in una sola richiesta.
 * Il body della richiesta deve essere un array json [], e può contenere oggetti di due tipi:
 * 1 - vedere POST /target/, aggiunta o sovrascrittura di un target.
 * 2 - oggetto eliminazione: 
 * {
 *    "id":"da eliminare",
 *    "delete":"ConfirmDeletion"
 * }
 * "delete" deve contenere quella esatta stringa, altrimenti viene ignorata la richiesta.
 * 
 * @openapi
 * /targets/multi:
 *   post:
 *     summary: Gestisce più target in una sola richiesta (batch)
 *     description: >
 *       Accetta un array JSON contenente operazioni miste di aggiunta/sovrascrittura
 *       (stesso formato di `POST /target/`) ed eliminazione.
 *       Per l'eliminazione, il campo `delete` deve contenere esattamente `"ConfirmDeletion"`,
 *       altrimenti l'elemento viene ignorato.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: array
 *             minItems: 1
 *             items:
 *               oneOf:
 *                 - type: object
 *                   title: Aggiungi o sovrascrivi target
 *                   required:
 *                     - id
 *                     - targets
 *                     - labels
 *                   properties:
 *                     id:
 *                       type: string
 *                       pattern: '^[a-zA-Z0-9]+$'
 *                       description: Identificativo alfanumerico del target
 *                       example: node01
 *                     targets:
 *                       type: array
 *                       minItems: 1
 *                       items:
 *                         type: string
 *                       example:
 *                         - "192.168.1.10:9100"
 *                     labels:
 *                       type: object
 *                       additionalProperties:
 *                         type: string
 *                       example:
 *                         env: production
 *                 - type: object
 *                   title: Elimina target
 *                   required:
 *                     - id
 *                     - delete
 *                   properties:
 *                     id:
 *                       type: string
 *                       pattern: '^[a-zA-Z0-9]+$'
 *                       description: Identificativo alfanumerico del target da eliminare
 *                       example: node02
 *                     delete:
 *                       type: string
 *                       enum:
 *                         - ConfirmDeletion
 *                       description: Deve contenere esattamente "ConfirmDeletion", altrimenti l'operazione viene ignorata
 *                       example: ConfirmDeletion
 *     responses:
 *       200:
 *         description: Operazioni batch elaborate
 *       400:
 *         description: Payload non valido (non è un array JSON)+
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       500:
 *         description: Errore del server 
 */
app.post('/targets/multi', async (req: Request, res: Response) => {

  const targets = parseCreationRequest(req.body);

  const msg = await createPrometheusTargets(targets);

  res.status(201).json(msg);
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ParseError) {
    res.status(400).send({ "status": "ERR", "error": `[${err.name}] ${err.message}` });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).send('{"status": "ERR", "error":"Invalid body"}');
    return;
  }
  console.error(err.stack);
  res.status(500).send('{"status": "ERR", "error":"Server Error"}');
});

// Override dell'errore 404 in HTML di default
app.use((req:Request, res:Response) => {
  res.status(404).json({
    "status": "ERR",
    "error": `Cannot ${req.method} ${req.originalUrl}`,
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[server]: Server in esecuzione su http://localhost:${PORT}`);
});


// Funzione che prende il body dell'endpoint /targets/multi, ne verifica la validità, e trasforma in array di entry validi da essere eseguiti.
function parseCreationRequest(body: unknown): Array<EntryFormat> {
  if (!Array.isArray(body)) {
    throw new ParseError("The body is not a valid JSON array")
  }

  const parsedTargets = body.map((element, index) => {
    try {
      return parseTargetEntry(element);
    } catch (error: unknown) {
      if (error instanceof ParseError) {
        error.message = `Target[${index}] ` + error.message;
      }
      throw error;// modifica il messaggio di errore e rilancia 
    }

  });

  if (parsedTargets.length < 1) {
    throw new ParseError("No target specified")
  }

  return parsedTargets;
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function isRecordAllStrings(value: unknown): value is Record<string, string> {
  if (!isRecord(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return (
    (proto === null || proto === Object.prototype) &&
    Object.values(value).every(item => typeof item === 'string')
  );
}


// Funzione  che fa il parsing della singola entry dell'array di /targets/multi, oppure del body di POST /target, ne verifica la validità, e genera un oggetto TargetFormat o DeleteFormat in base al tipo di body.
// Attenzione, mandare DeleteFormat a POST /target non è valido e viene considerato sintassi errata.
function parseTargetEntry(element: object): EntryFormat {
  if (!isRecord(element)) {
    throw new ParseError(`Is not an object`)
  }

  if (element.id === null || element.id === undefined || typeof element.id !== 'string' || element.id === "") { // non controllo id duplicato, un id già esistente farà update/override
    throw new ParseError(`Has invalid id`)
  }
  //////////////controllo per DeleteFormat
  if (element.delete !== null && element.delete !== undefined) {
    if (typeof element.delete == 'string' && DELETE_SAFE_WORD.match(element.delete)) { // se delete ha il testo sbagliato o non è stringa, considero come formato errato dei dati
      return {
        id: element.id,
        type: "Delete",
        delete: element.delete,
      } as DeleteFormat;
    } else {
      throw new ParseError(`Delete request is malformed, delete field should be '${DELETE_SAFE_WORD}'`);
    }
  }
  ////////////////////////////////////////

  if (!Array.isArray(element.targets) ||
    !element.targets.every(target => typeof target === 'string')
  ) {
    throw new ParseError(`Has invalid target urls`)
  }
  if (element.targets.length === 0) {
    throw new ParseError(`Has no target specified`)
  }

  if (!isRecordAllStrings(element.labels)) {
    throw new ParseError(`Has non-string labels`)
  }

  return {
    id: element.id,
    type: "Target",
    targets: element.targets,
    labels: element.labels,
  } as TargetFormat;
}

