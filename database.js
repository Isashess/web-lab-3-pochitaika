const mongoose = require('mongoose')
const fs = require('node:fs')
const path = require('node:path')
const { MongoMemoryServer } = require('mongodb-memory-server-core')

// Можно подключиться к своей MongoDB или запустить локальный процесс с файлами на диске.
async function connect() {
  let uri = process.env.MONGO_URI
  let local
  if (!uri) {
    const dbPath = path.join(__dirname, 'data')
    fs.mkdirSync(dbPath, {recursive:true})
    local = await MongoMemoryServer.create({
      binary:{version:'8.0.12'}, instance:{dbPath,storageEngine:'wiredTiger',ip:'127.0.0.1'}
    })
    uri = local.getUri('pochitaika')
    fs.writeFileSync(path.join(dbPath,'port.txt'),new URL(uri).port)
  }
  await mongoose.connect(uri, {serverSelectionTimeoutMS:5000})
  return local
}
module.exports = connect