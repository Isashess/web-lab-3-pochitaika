const express = require('express')
const session = require('express-session')
const {MongoStore} = require('connect-mongo')
const mongoose = require('mongoose')
const crypto = require('node:crypto')
const bcrypt = require('bcrypt')
const connect = require('./database')
const {Book,Category,Publisher,Property,Image,User,Feedback,Action,Order,details,seed} = require('./models')
const app = express()
const database = connect()
const validId = mongoose.isObjectIdOrHexString
const statuses = {new:'Новое',in_progress:'В работе',resolved:'Решено'}
const token = () => crypto.randomBytes(32).toString('hex')
const text = value => typeof value === 'string' ? value.trim() : ''
const fail = (res,error,code=400) => res.status(code).json({error})
const recent = (array=[],value) => [value,...array.filter(x=>x!==value)].slice(0,5)
const log = (req,action) => Action.create({user_id:req.session.user_id,action,page:req.path})
const own = req => ({user_id:req.session.user_id})
const latest = model => req => model.find(own(req)).sort({created_at:-1}).limit(30)
const reviews = latest(Feedback), actions = latest(Action), orders = latest(Order)

app.set('view engine','ejs')
app.use(express.static('public',{index:false}))
app.use(express.json({limit:'32kb'}))
app.use(session({
  name:process.env.PORT==='8875'?'demo.sid':'shop.sid', secret:process.env.SESSION_SECRET || token(),
  store: MongoStore.create({clientPromise:database.then(()=>mongoose.connection.getClient()),
    collectionName:'user_sessions'}),
  resave:false, saveUninitialized:false, rolling:true,
  cookie:{httpOnly:true,sameSite:'lax',maxAge:3600000}
}))
app.use(async (req,res,next)=>{
  req.session.csrf ??= token()
  req.session.created_at ??= new Date()
  req.session.ip_address = req.ip
  req.session.user_agent = (req.get('User-Agent') || '').slice(0,250)
  if (req.method!=='GET' && req.get('X-CSRF-Token')!==req.session.csrf)
    return fail(res,'Обновите страницу и повторите действие.',403)
  req.user = req.session.user_id ? await User.findById(req.session.user_id) : null
  Object.assign(res.locals,{user:req.user,csrf:req.session.csrf,statuses,
    date:d=>d.toLocaleString('ru-RU'),covers:require('./books.json').map(b=>b.image)})
  res.set('Cache-Control','no-store')
  next()
})
function auth(req,res,next) {
  if(req.user) return next()
  if(req.path==='/account') return res.redirect('/login')
  fail(res,'Сначала войдите в аккаунт.',401)
}
function admin(req,res,next) {
  if(req.user?.role!=='admin') return fail(res,'Доступ только администратору.',403)
  next()
}
function page(res,title,view,data={}) {
  res.render('layout',{title,view,...data})
}

// Страницы и поиск
app.get('/',async (req,res)=>page(res,'Книжный магазин','index',{genres:await Category.find().sort('_id')}))
app.get('/contacts',(req,res)=>page(res,'Контакты','contacts'))
app.get('/authors',async (req,res)=>{
  const books = await Book.find()
  const authors = [...new Map(books.map(b=>[b.author,b])).values()]
  page(res,'Авторы','authors',{authors})
})
app.get(['/catalog','/api/search'],async (req,res)=>{
  const q = text(req.query.q ?? req.query.query)
  if(q.length>80 || (req.path==='/api/search' && !q)) return fail(res,'Введите от 1 до 80 символов.')
  if(q) req.session.queries = recent(req.session.queries,q)
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i')
  const books = await Book.find({$or:[{name:pattern},{author:pattern},{description:pattern}]})
  if(req.path==='/api/search') return res.json(books)
  page(res,'Каталог','catalog',{books,genres:await Category.find().sort('_id'),q})
})
app.get('/book/:id',async (req,res)=>{
  const book = validId(req.params.id) && await Book.findById(req.params.id).populate('manufacturer_id')
  if(!book) return res.status(404).send('Книга не найдена')
  req.session.views = recent(req.session.views,book.id)
  page(res,book.name,'book',{book,props:await Property.find({product_id:book.id})})
})

// Регистрация и вход
function profile(body) {
  const name = text(body.name), email = text(body.email).toLowerCase()
  if(name.length>=2 && name.length<=60 && email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return {name,email}
}
function validPassword({password,confirm_password}) {
  return typeof password==='string' && [...password].length>=8 &&
    Buffer.byteLength(password)<=72 && password===confirm_password
}
app.get('/login',(req,res)=>req.user ? res.redirect('/account') : page(res,'Вход','login'))
app.post('/api/register',async (req,res)=>{
  const fields = profile(req.body)
  if(!fields || ![true,'on'].includes(req.body.consent) || !validPassword(req.body))
    return fail(res,'Проверьте имя, почту, согласие и совпадение паролей (от 8 символов до 72 байт).')
  await User.create({...fields,password_hash:await bcrypt.hash(req.body.password,10)})
  res.status(201).json({message:'Аккаунт создан. Теперь войдите.'})
})
app.post('/api/login',async (req,res)=>{
  const user = await User.findOne({email:text(req.body.email).toLowerCase()}).select('+password_hash')
  if(!user || typeof req.body.password!=='string' || Buffer.byteLength(req.body.password)>72 ||
     !await bcrypt.compare(req.body.password,user.password_hash)) return fail(res,'Неверная почта или пароль.',401)
  const guest = req.user ? [] : req.session.cart || []
  for(const item of guest) {
    const row = user.cart.find(r=>r.product_id.equals(item.product_id))
    if(row) row.quantity = Math.min(row.quantity+item.quantity,99)
    else user.cart.push(item)
  }
  user.last_login = new Date()
  await user.save()
  const {views,queries} = req.session
  await new Promise((ok,no)=>req.session.regenerate(err=>err?no(err):ok()))
  Object.assign(req.session,{user_id:user.id,csrf:token(),created_at:new Date(),ip_address:req.ip,user_agent:req.get('User-Agent'),cart:user.cart,views,queries})
  await log(req,'Вход')
  res.json({redirect:'/account'})
})
app.post('/api/logout',auth,async (req,res)=>{
  await log(req,'Выход')
  req.session.destroy(()=>res.clearCookie(process.env.PORT==='8875'?'demo.sid':'shop.sid').json({redirect:'/'}))
})
app.get('/account',auth,async (req,res)=>{
  const ids = req.session.views || []
  const books = await Book.find({_id:{$in:ids}})
  page(res,'Личный кабинет','account',{feedback:await reviews(req),history:await actions(req),
    orders:await orders(req),queries:req.session.queries||[],viewed:ids.map(id=>books.find(b=>b.id===id)).filter(Boolean)})
})
app.get('/api/profile',auth,(req,res)=>res.json(req.user))
app.put('/api/profile',auth,async (req,res)=>{
  const fields = profile(req.body)
  if(!fields) return fail(res,'Проверьте имя и почту.')
  await req.user.updateOne(fields)
  await log(req,'Изменение профиля')
  res.json({redirect:'/account'})
})
app.post('/api/password',auth,async (req,res)=>{
  const user = await User.findById(req.user.id).select('+password_hash')
  if(!validPassword(req.body) || typeof req.body.old!=='string' || !await bcrypt.compare(req.body.old,user.password_hash))
    return fail(res,'Проверьте старый пароль и повтор нового.')
  user.password_hash = await bcrypt.hash(req.body.password,10)
  await user.save()
  await log(req,'Смена пароля')
  res.json({message:'Пароль изменён.'})
})
app.get('/api/actions',auth,async (req,res)=>res.json(await actions(req)))
app.get('/api/feedback',auth,async (req,res)=>res.json(await reviews(req)))
app.post('/api/feedback',auth,async (req,res)=>{
  const subject=text(req.body.subject), message=text(req.body.message)
  const rating=req.body.rating==null || req.body.rating==='' ? undefined : Number(req.body.rating)
  if(!subject || subject.length>100 || message.length<10 || message.length>2000 ||
    (rating!==undefined && ![1,2,3,4,5].includes(rating))) return fail(res,'Проверьте тему, сообщение и оценку.')
  await Feedback.create({...own(req),subject,message,rating})
  await log(req,'Отправка обращения')
  res.status(201).json({redirect:'/account#feedback'})
})

// Корзина. Цены для заказа берём только из базы.
async function cartRows(req) {
  const cart = req.user?.cart ?? req.session.cart ?? []
  const books = await Book.find({_id:{$in:cart.map(i=>i.product_id)},available:true})
  const rows = []
  for(const item of cart) {
    const book = books.find(b=>b.id===String(item.product_id))
    if(book) rows.push({product_id:book.id,quantity:item.quantity,name:book.name,price:book.price,image:book.image})
  }
  return rows
}
app.get('/api/cart',async (req,res)=>res.json(await cartRows(req)))
app.put('/api/cart',async (req,res)=>{
  const items = req.body.items
  if(!Array.isArray(items) || items.length>100 || items.some(i=>!i || !validId(i.product_id) ||
     !Number.isInteger(i.quantity) || i.quantity<1 || i.quantity>99)) return fail(res,'Некорректная корзина.')
  const ids = items.map(i=>i.product_id)
  if(await Book.countDocuments({_id:{$in:ids},available:true})!==items.length)
    return fail(res,'Наличие книг изменилось. Обновите страницу.')
  req.session.cart = items.map(({product_id,quantity})=>({product_id,quantity}))
  if(req.user) {
    req.user.cart = req.session.cart
    await req.user.save()
  }
  res.json(await cartRows(req))
})
app.post('/api/order',auth,async (req,res)=>{
  const items = await cartRows(req)
  if(!items.length || items.length!==req.user.cart.length) return fail(res,'Проверьте состав корзины.')
  const total = items.reduce((sum,i)=>sum+i.price*i.quantity,0)
  const result = await User.updateOne({_id:req.user.id,cart:req.user.cart},{$set:{cart:[]}})
  if(!result.modifiedCount) return fail(res,'Корзина изменилась. Обновите страницу.')
  try {
    await Order.create({...own(req),items,total})
  } catch(error) {
    await User.updateOne({_id:req.user.id,cart:[]},{cart:req.user.cart})
    throw error
  }
  req.session.cart=[]
  await log(req,'Оформление заказа')
  res.json({redirect:'/account#orders'})
})

// Управление магазином
app.get('/admin',admin,async (req,res)=>{
  const sort = ['name','author','price','-price'].includes(req.query.sort) ? req.query.sort : 'name'
  page(res,'Управление','admin',{sort,books:await Book.find().sort(sort),
    edit:validId(req.query.edit) ? await Book.findById(req.query.edit) : null,
    genres:await Category.find().sort('_id'),publishers:await Publisher.find(),users:await User.find(),
    feedback:await Feedback.find().populate('user_id','name').sort({created_at:-1})})
})
app.use('/api/admin',admin)
app.post('/api/admin/book',async (req,res)=>{
  const b = req.body
  const name=text(b.name), author=text(b.author), description=text(b.description), price=Number(b.price)
  if(!name || name.length>160 || !author || author.length>100 || !description || description.length>2000 || !Number.isSafeInteger(price) || price<1 || price>1000000 ||
    !res.locals.covers.includes(b.image) || !validId(b.category_id) || !validId(b.manufacturer_id) ||
    !await Category.exists({_id:b.category_id}) || !await Publisher.exists({_id:b.manufacturer_id}))
    return fail(res,'Проверьте поля книги.')
  const book = b.id ? validId(b.id) && await Book.findById(b.id) : new Book({alias:crypto.randomUUID()})
  if(!book) return fail(res,'Книга не найдена.',404)
  Object.assign(book,{name,author,description,price,image:b.image,available:!!b.available,
    manufacturer_id:b.manufacturer_id,category_id:b.category_id,short_description:description.slice(0,200),
    meta_title:name,meta_description:description.slice(0,200),meta_keywords:author})
  await book.save()
  await details(book)
  res.json({redirect:'/admin'})
})
app.post('/api/admin/delete',async (req,res)=>{
  const product_id = req.body.id
  if(!validId(product_id)) return fail(res,'Некорректный номер книги.')
  await Book.deleteOne({_id:product_id})
  await Property.deleteMany({product_id})
  await Image.deleteMany({product_id})
  await User.updateMany({},{$pull:{cart:{product_id}}})
  res.json({redirect:'/admin'})
})
app.post('/api/admin/role',async (req,res)=>{
  const {id,role}=req.body
  if(!validId(id) || String(id).toLowerCase()===req.user.id || !['admin','user'].includes(role)) return fail(res,'Роль изменить нельзя.')
  await User.updateOne({_id:id},{role})
  res.json({redirect:'/admin#users'})
})
app.post('/api/admin/status',async (req,res)=>{
  const {id,status}=req.body
  if(!validId(id) || !Object.hasOwn(statuses,status)) return fail(res,'Проверьте статус.')
  await Feedback.updateOne({_id:id},{status})
  res.json({redirect:'/admin#feedback'})
})
app.use((err,req,res,next)=>{
  if(err.code===11000) return fail(res,'Такая почта уже зарегистрирована.',409)
  console.error(err.name,err.code,req.path,err.stack?.split('\n').find(s=>s.includes('server.js')))
  fail(res,'Ошибка обработки запроса.',err.status || 500)
})

async function start() {
  await database
  await seed()
  const port = Number(process.env.PORT || 8874)
  app.listen(port,'127.0.0.1',()=>{
    const url = 'http://127.0.0.1:'+port
    console.log(url)
    if(process.env.OPEN_SHOP==='1' && process.platform==='win32')
      require('node:child_process').execFile('explorer.exe',[url])
  })
}
start().catch(error=>{
  console.error('Не удалось запустить сервер. Проверьте MongoDB, папку data и порт.',error.name,error.code)
  process.exit(1)
})




