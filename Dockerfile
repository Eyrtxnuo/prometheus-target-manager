#copiato da https://medium.com/@robinviktorsson/containerizing-a-typescript-node-js-application-with-docker-a-step-by-step-guide-be7fc87191f8
#modificato per deno

FROM denoland/deno:alpine


## Variabili d'ambiente 
# Porta esposta esternamente dal docker
ENV PORT=9089
# Path INTERNO(nel docker) usato come mount point per la cartella dei target
ENV TARGETS_PATH=/etc/prometheus/targets

WORKDIR /app

# Install delle dipendenze
COPY deno.json deno.lock ./
RUN deno ci

# Copia tutti i file, e asegna owner deno 
COPY --chown=deno:deno . .

# Check errori di typescript
RUN deno check src/index.ts

# Cerca e installa le dipendenze direttamente dal codice
RUN deno cache src/index.ts

# Crea path e dai accessi a deno
RUN mkdir -p $TARGETS_PATH && chown -R deno:deno $TARGETS_PATH

# Expose the application's port
EXPOSE $PORT/tcp

# Start 
ENTRYPOINT []
# Permette solo bind alla $PORT (non permette accesso a internet) e Read + Write solo per $TARGETS_PATH (least privilege)
CMD sh -c "deno run --allow-net=:${PORT} --allow-env --allow-read=/deno-dir,/app,${TARGETS_PATH} --allow-write=${TARGETS_PATH} src/index.ts"