// Сквозной тест использует отдельную временную MongoDB.
const { MongoMemoryServer } = require('mongodb-memory-server-core')
const mongoose = require('mongoose')
const {spawn} = require('node:child_process')
const assert = require('node:assert/strict')
const {User,Category,Publisher,Order,Image,Property} = require('./models')
const password = require('node:crypto').randomUUID()
const port=18874
let server,db,cookie='',csrf=''
async function request(path,method='GET',body,status=200) {
  const r=await fetch('http://127.0.0.1:'+port+path,{method,headers:{cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(body)})
  cookie=r.headers.get('set-cookie')?.split(';')[0] ?? cookie
  const result=await r.text()
  assert.equal(r.status,status,path+' '+r.status)
  if(r.headers.get('content-type').includes('json')) return JSON.parse(result)
  csrf=result.match(/name="csrf" content="([^"]+)"/)?.[1] || csrf
  return result
}
async function start(){
  cookie='';csrf=''
  server=spawn(process.execPath,['server.js'],{env:{...process.env,MONGO_URI:db.getUri('testshop'),PORT:port},stdio:['ignore','pipe','inherit']})
  await new Promise((ok,no)=>{
    server.once('exit',()=>no(Error('Сервер остановлен')))
    server.stdout.once('data',ok)
  })
  await request('/')
}
async function stop(){
  await new Promise(ok=>{server.once('exit',ok);server.kill()})
}
async function test(){
  db=await MongoMemoryServer.create({binary:{version:'8.0.12'}})
  await mongoose.connect(db.getUri('testshop'))
  await start()
  await request('/api/profile','GET',undefined,401)
  const data={name:'Читатель',email:'reader@example.test',password,confirm_password:password,consent:true}
  await request('/api/register','POST',{...data,confirm_password:'wrong'},400)
  await request('/api/register','POST',data,201)
  await request('/api/register','POST',data,409)
  const [book]=await request('/api/search?q=Раскольникова')
  assert.equal(book.name,'Преступление и наказание')
  await request('/book/'+book._id)
  const items=[{product_id:book._id,quantity:2}]
  await request('/api/cart','PUT',{items})
  await request('/api/login','POST',{...data,password:'bad'},401)
  await request('/api/login','POST',data)
  assert.match(await request('/account'),/Раскольникова/)
  assert.equal((await request('/api/profile')).password_hash,undefined)
  await request('/admin','GET',undefined,403)
  await request('/api/admin/delete','POST',{id:book._id},403)
  await request('/api/profile','PUT',{name:'Иван',email:data.email})
  const review={subject:'Вопрос',message:'Книга есть в наличии?',rating:5}
  await request('/api/feedback','POST',{...review,rating:6},400)
  await request('/api/feedback','POST',review,201)
  const [f]=await request('/api/feedback')
  const next=password+'1'
  await request('/api/password','POST',{old:password,password:next,confirm_password:next})
  await request('/api/logout','POST',{})
  await stop()
  await start()
  await request('/api/login','POST',{...data,password:next})
  await request('/account')
  assert.equal((await request('/api/cart'))[0].quantity,2)
  await request('/api/order','POST',{})
  assert.equal((await Order.findOne()).total,1080)
  assert.ok(/Итого.*1\s?080 ₽/.test(await request('/account')), 'Итог заказа 1 080 ₽')
  assert.ok((await request('/api/actions')).length>=7)
  require('node:child_process').execFileSync(process.execPath,['admin.js',data.email],{env:{...process.env,MONGO_URI:db.getUri('testshop')}})
  await request('/admin?sort=-price')
  await request('/api/admin/status','POST',{id:f._id,status:'resolved'})
  assert.equal((await request('/api/feedback'))[0].status,'resolved')
  const b={name:'Тестовая книга',author:'Автор',price:120,image:book.image,description:'Описание',available:true,
    category_id:(await Category.findOne()).id,manufacturer_id:(await Publisher.findOne()).id}
  await request('/api/admin/book','POST',b)
  const id=(await request('/api/search?q=Тестовая'))[0]._id
  await request('/admin?edit='+id)
  await request('/api/admin/book','POST',{...b,id,price:160})
  assert.equal((await request('/api/search?q=Тестовая'))[0].price,160)
  await request('/api/admin/delete','POST',{id})
  assert.equal(await Image.countDocuments({product_id:id}),0)
  assert.equal(await Property.countDocuments({product_id:id}),0)
  console.log('OK: регистрация, права, профиль, поиск, отзывы, перезапуск, заказ, журнал и админка')
}
test().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
  if(server && server.exitCode===null && !server.killed) await stop()
  await mongoose.disconnect()
  if(db) await db.stop()
})
