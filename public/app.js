const burger = document.querySelector('.burger');
const nav = document.querySelector('#main-nav');

function setMenu(open) {
  burger.setAttribute('aria-expanded', String(open));
  burger.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
  nav.classList.toggle('nav_open', open);
}

burger.addEventListener('click', () => {
  setMenu(burger.getAttribute('aria-expanded') !== 'true');
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && burger.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    if (burger.getClientRects().length) burger.focus();
  }
});
document.documentElement.classList.add('js');

const password = document.querySelector('#register-password');
const confirmation = document.querySelector('#register-confirm');
if (password && confirmation) {
  function checkPasswords() {
    const different = confirmation.value !== '' && password.value !== confirmation.value;
    confirmation.setCustomValidity(different ? 'Пароли должны совпадать.' : '');
  }
  password.addEventListener('input', checkPasswords);
  confirmation.addEventListener('input', checkPasswords);
}

// Все формы отправляют данные в API в формате JSON.
const csrf = document.querySelector('meta[name=csrf]').content
async function api(path, method='GET', data) {
  const response = await fetch('/api/'+path, {
    method, headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
    body:JSON.stringify(data)
  })
  const result = await response.json()
  if(!response.ok) throw new Error(result.error)
  return result
}
for(const form of document.querySelectorAll('[data-api]')) {
  form.onsubmit = async event=>{
    event.preventDefault()
    const path = form.dataset.api
    if(path==='admin/delete' && !confirm('Удалить книгу?')) return
    const values = Object.fromEntries(new FormData(form))
    let notice = form.querySelector('output')
    if(!notice) notice = form.appendChild(document.createElement('output'))
    try {
      const result = await api(path,form.dataset.method || 'POST',values)
      if(path==='login' || path==='logout') localStorage.removeItem('shop-cart')
      if(result.redirect) return location.assign(result.redirect)
      form.reset()
      notice.textContent = result.message
      if(path==='register') document.querySelector('[data-api=login] input').value=values.email
    } catch(error) { notice.textContent = error.message }
  }
}

// Три слайда меняются по стрелкам.
const slider = document.querySelector('.slides')
if(slider) {
  const heading = document.querySelector('.hero h1')
  const picture = document.querySelector('.hero__image')
  const link = document.querySelector('.hero a')
  const subtitle = document.querySelector('.hero p')
  const slides = [
    [heading.innerHTML,subtitle.textContent,'hero',picture.alt,'','Открыть каталог'],
    ['<span class="hero__highlight hero__highlight_white">Открой</span><br>мир<br><span class="hero__highlight">романов.</span>','От Толстого до Булгакова.','promo','Читательница с двумя книгами','#novels','Выбрать роман'],
    ['<span class="hero__highlight hero__highlight_white">Прочти</span><br>за один<br><span class="hero__highlight">вечер.</span>','Рассказы Пушкина, Гоголя и Тургенева.','stories','Девушка с книгой','#stories','К рассказам']
  ]
  let current = 0
  function move(step) {
    current=(current+step+slides.length)%slides.length
    const [title,copy,image,alt,section,label]=slides[current]
    heading.innerHTML=title
    subtitle.textContent=copy
    picture.src=image==='stories' ? '/images/slide-reader.png' : '/images/'+image+'-reader.webp'
    picture.alt=alt
    link.href='/catalog'+section
    link.textContent=label
    slider.querySelector('span').textContent=(current+1)+' / 3'
  }
  slider.firstElementChild.onclick=()=>move(-1)
  slider.lastElementChild.onclick=()=>move(1)
}

// Для гостя восстанавливаем корзину из localStorage, для читателя — из базы.
const basket = document.querySelector('#basket')
const order = document.querySelector('#order')
let cart = []
function draw(rows) {
  cart=rows
  const items = document.querySelector('#items')
  items.replaceChildren()
  let total=0, count=0
  for(const item of rows) {
    const row=document.createElement('div')
    row.className='cart-item'
    const image=document.createElement('img')
    image.src=item.image
    image.alt=''
    const info=document.createElement('div')
    const title=document.createElement('strong')
    title.textContent=item.name
    const price=document.createElement('small')
    price.textContent=item.price+' ₽ за книгу'
    const stepper=document.createElement('div')
    stepper.className='quantity'
    function control(label,description,step) {
      const button=document.createElement('button')
      button.textContent=label
      button.setAttribute('aria-label',description+' — '+item.name)
      button.onclick=()=>change(item.product_id,step)
      return button
    }
    const minus=control('−','Уменьшить количество',-1)
    const plus=control('+','Увеличить количество',1)
    minus.disabled=item.quantity===1
    plus.disabled=item.quantity===99
    stepper.append(minus,String(item.quantity),plus)
    info.append(title,price,stepper)
    const cost=document.createElement('div')
    cost.className='cart-cost'
    cost.append((item.price*item.quantity).toLocaleString('ru-RU')+' ₽',control('Удалить','Удалить',-item.quantity))
    row.append(image,info,cost)
    items.append(row)
    count+=item.quantity
    total+=item.price*item.quantity
  }
  const badge=document.querySelector('#count')
  badge.textContent=count
  badge.hidden=!count
  badge.parentElement.setAttribute('aria-label','Открыть корзину. Книг: '+count)
  const summary=document.querySelector('#total')
  const sum=document.createElement('strong')
  sum.textContent=total.toLocaleString('ru-RU')+' ₽'
  summary.replaceChildren('Итого',sum)
  summary.hidden=!count
  basket.querySelector('.button').hidden=!count
  if(!count) {
    const empty=document.createElement('p')
    empty.textContent='Здесь появятся книги, которые вы добавите из каталога.'
    const link=document.createElement('a')
    link.href='/catalog'
    link.className='button'
    link.textContent='Выбрать книгу'
    items.append(empty,link)
  }
  localStorage.setItem(order?'shop-account':'shop-cart',JSON.stringify(rows.map(({product_id,quantity})=>({product_id,quantity}))))
}
async function loadCart() {
  let rows=await api('cart')
  if(!order && !rows.length) {
    const saved=JSON.parse(localStorage.getItem('shop-cart') || '[]')
    if(saved.length) {
      try { rows=await api('cart','PUT',{items:saved}) }
      catch { localStorage.removeItem('shop-cart') }
    }
  }
  draw(rows)
}
const ready=loadCart().catch(error=>console.error(error))
let saving=false
async function change(id,step) {
  await ready
  if(saving) return
  saving=true
  try {
    const items=cart.map(({product_id,quantity})=>({product_id,quantity}))
    const item=items.find(i=>i.product_id===id)
    if(item) item.quantity+=step
    else items.push({product_id:id,quantity:1})
    draw(await api('cart','PUT',{items:items.filter(i=>i.quantity>0)}))
    if(!basket.open) basket.showModal()
  } catch(error) { alert(error.message) }
  finally { saving=false }
}
for(const btn of document.querySelectorAll('[data-open]')) btn.onclick=()=>basket.showModal()
for(const btn of document.querySelectorAll('[data-add]')) btn.onclick=()=>change(btn.dataset.add,1)
if(order) order.onclick=async ()=>{
  try {
    const result=await api('order','POST',{})
    localStorage.removeItem('shop-account')
    location.assign(result.redirect)
  } catch(error) { alert(error.message) }
}


// Кнопка меняет видимость только соседнего поля.
for (const eye of document.querySelectorAll('.eye')) {
  const input = eye.previousElementSibling
  function reveal(visible) {
    input.type = visible ? 'text' : 'password'
    eye.title = visible ? 'Скрыть пароль' : 'Показать пароль'
    eye.setAttribute('aria-label', eye.title)
  }
  eye.onclick = () => reveal(input.type === 'password')
  input.form.addEventListener('reset', () => reveal(false))
}
