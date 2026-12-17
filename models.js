const mongoose = require('mongoose')
const id = mongoose.Schema.Types.ObjectId
function model(name, fields) {
  return mongoose.model(name, new mongoose.Schema(fields), name)
}

const Category = model('categories', { name: String, alias: String, color: String })
const Publisher = model('manufacturers', { name: String })
const Book = model('products', {
  name: { type: String, required: true }, author: String, bio: String,
  alias: { type: String, unique: true }, category_id: { type: id, ref: 'categories' },
  manufacturer_id: { type: id, ref: 'manufacturers' },
  short_description: String, description: String, image: String,
  price: { type: Number, min: 0 }, available: { type: Boolean, default: true },
  meta_title: String, meta_keywords: String, meta_description: String
})
const Property = model('product_properties', {
  product_id: id, property_name: String, property_value: String, property_price: Number
})
const Image = model('product_images', { product_id: id, image: String, title: String })
const created = { type: Date, default: Date.now }
const item = { _id: false, product_id: id, quantity: {type:Number,min:1,max:99} }
const User = model('users', {
  name: String, email: { type: String, unique: true, required: true },
  password_hash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user','admin'], default: 'user' },
  created_at: created, last_login: Date, cart: [item]
})
const Feedback = model('feedback', {
  user_id: {type:id,ref:'users'}, subject: String, message: String,
  rating: {type:Number,min:1,max:5}, created_at: created,
  status: { type: String, enum: ['new','in_progress','resolved'], default: 'new' }
})
const Action = model('user_actions', { user_id: id, action: String, page: String, created_at: created })
const Order = model('orders', {
  user_id: id, created_at: created, total: Number,
  items: [{ ...item, name: String, price: Number }]
})

// Дополнительные данные книги связаны с ней по product_id.
async function details(book) {
  const product_id = book._id
  await Image.updateOne({product_id}, {image:book.image,title:book.name}, {upsert:true})
  await Property.updateOne({product_id}, {
    property_name:'Язык', property_value:'Русский', property_price:0
  }, {upsert:true})
}

async function seed() {
  await User.init()
  if (await Category.exists({})) return
  const genres = await Category.create([
    {name:'Романы',alias:'novels',color:'rose'},
    {name:'Повести и рассказы',alias:'stories',color:'blue'},
    {name:'Пьесы',alias:'plays',color:'green'}
  ])
  const publishers = await Publisher.create([{name:'Эксмо'},{name:'АСТ'},{name:'ОГИ'}])
  for (const data of require('./books.json')) {
    const publisher = ['war','overcoat'].includes(data.alias) ? 1 : data.alias==='snowstorm' ? 2 : 0
    const book = await Book.create({...data, category_id:genres.find(g=>g.alias===data.category)._id,
      manufacturer_id:publishers[publisher]._id, short_description:data.description,
      meta_title:data.name, meta_keywords:data.author, meta_description:data.description})
    await details(book)
  }
}
module.exports = {Book,Category,Publisher,Property,Image,User,Feedback,Action,Order,details,seed}