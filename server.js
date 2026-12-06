'use strict';
require('./src/env').loadEnv();
const { createApp } = require('./src/app');

const port = parseInt(process.env.PORT, 10) || 3100;
const { server } = createApp();
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => {
  console.log('TomGizz działa na http://' + host + ':' + port);
});
