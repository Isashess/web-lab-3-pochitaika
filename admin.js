// Запуск в соседнем терминале при работающем сайте.
const mongoose = require('mongoose')
const fs = require('node:fs')
const {User} = require('./models')
async function grant() {
  const email = process.argv[2]?.trim().toLowerCase()
  if(!email) return console.log('Введите npm run admin -- адрес_почты')
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:'+Number(fs.readFileSync('data/port.txt','utf8'))+'/pochitaika'
  await mongoose.connect(uri,{serverSelectionTimeoutMS:3000})
  const result = await User.updateOne({email},{role:'admin'})
  console.log(result.matchedCount ? 'Права выданы. Обновите страницу.' : 'Сначала зарегистрируйте этот адрес.')
}
grant().catch(()=>{console.error('Проверьте, запущен ли сайт.');process.exitCode=1})
  .finally(()=>mongoose.disconnect())