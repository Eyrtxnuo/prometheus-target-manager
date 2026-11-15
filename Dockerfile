#copiato da https://medium.com/@robinviktorsson/containerizing-a-typescript-node-js-application-with-docker-a-step-by-step-guide-be7fc87191f8

FROM denoland/deno:alpine

ENV PORT=9089
ENV TARGETS_PATH=/etc/prometheus/targets



WORKDIR /app

# Copy package.json and package-lock.json (or yarn.lock) first to leverage Docker caching
#COPY package*.json ./

#RUN npm install

# Copy the rest of the application files
COPY --chown=deno:deno . .

# Compile TypeScript to JavaScript
RUN deno cache src/index.ts

RUN mkdir -p $TARGETS_PATH && chown -R deno:deno $TARGETS_PATH

# Expose the application's port
EXPOSE $PORT/tcp

# Command to start the application
ENTRYPOINT []
CMD sh -c "deno run --allow-net=:${PORT} --allow-env --allow-read=${TARGETS_PATH} --allow-write=${TARGETS_PATH} src/index.ts"