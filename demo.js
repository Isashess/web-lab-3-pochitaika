const mongoose = require('mongoose')
const {MongoMemoryServer} = require('mongodb-memory-server-core')
const {User,Feedback,seed} = require('./models')
const bcrypt = require('bcrypt')

// Только для локальной демонстрации. Публичные примеры работают в пустой временной базе.
async function demo() {
  const db = await MongoMemoryServer.create({binary:{version:'8.0.12'}})
  const uri = db.getUri('demo')
  await mongoose.connect(uri)
  await seed()
  for (const role of ['reader','admin']) {
    const user = await User.create({
      name:role==='reader'?'Александр':'Анна',
      email:role+'@example.test', role:role==='admin'?'admin':'user',
      password_hash:await bcrypt.hash(role+'-demo',10)
    })
    if(role==='reader') await Feedback.create({user_id:user.id,subject:'Доставка',
      message:'Можно ли забрать книгу в субботу?',rating:5})
  }
  await mongoose.disconnect()
  process.env.MONGO_URI=uri
  process.env.PORT='8875'
  require('./server')
}
demo().catch(()=>{console.error('Не удалось запустить демонстрацию.');process.exit(1)})
