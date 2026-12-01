# Node server example

One process, no framework: `node:http` serves `docs/<name>.json` at `/<name>`.

```sh
npm start            # http://localhost:3000/ (PORT to change it)
curl localhost:3000/guide                              # an HTML page
curl -H 'Accept: text/markdown' localhost:3000/guide   # Markdown (or ?format=md)
curl -H 'Accept: text/plain' localhost:3000/guide      # text (or ?format=txt)
```

`/` lists the docs by title. A name with a path separator, or no such file, is 404; a doc that fails
`validate` is 500 with its codes. `createServer({ dir })` returns the server, not yet listening.
