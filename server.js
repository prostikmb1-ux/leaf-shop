require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { Bot, InlineKeyboard } = require('grammy');

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID ? String(process.env.ADMIN_CHAT_ID).trim() : '';
const WEBAPP_URL = process.env.WEBAPP_URL ? process.env.WEBAPP_URL.trim() : '';
const PORT = Number(process.env.PORT) || 3000;

if (!BOT_TOKEN || BOT_TOKEN === 'вставь_сюда_токен_бота') {
  console.error('❌ Ошибка: не задан BOT_TOKEN в файле .env или переменных окружения.');
  process.exit(1);
}

const DATA_FILE = path.join(__dirname, 'data.json');
const REWARDS_FILE = path.join(__dirname, 'rewards.json');

// Загрузка и сохранение базы данных (data.json)
function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Ошибка чтения data.json:', err);
  }
  return { users: {}, lastCustomerId: null };
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function loadRewards() {
  try {
    const raw = fs.readFileSync(REWARDS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Ошибка чтения rewards.json:', err);
    return [];
  }
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function ensureUser(data, tgUser) {
  const id = String(tgUser.id);
  if (!data.users[id]) {
    data.users[id] = {
      id,
      firstName: tgUser.first_name || 'Гость',
      username: tgUser.username || '',
      balance: 0,
      orders: []
    };
  } else {
    data.users[id].firstName = tgUser.first_name || data.users[id].firstName;
    data.users[id].username = tgUser.username || data.users[id].username;
  }

  if (id !== ADMIN_CHAT_ID) {
    data.lastCustomerId = id;
  }
  return data.users[id];
}

// Проверка подписи Telegram WebApp initData
function verifyInitData(initData) {
  if (!initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(BOT_TOKEN)
    .digest();

  const calculatedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const calcBuf = Buffer.from(calculatedHash, 'hex');
  if (hashBuf.length !== calcBuf.length || !crypto.timingSafeEqual(hashBuf, calcBuf)) {
    return null;
  }

  const userRaw = params.get('user');
  if (!userRaw) return null;
  try {
    return JSON.parse(userRaw);
  } catch {
    return null;
  }
}

// Находим получателя для команд /add и /sub
function resolveTargetUser(data, arg) {
  const users = Object.values(data.users);
  if (arg) {
    const clean = arg.replace(/^@/, '').toLowerCase();
    const byId = data.users[arg];
    if (byId) return byId;
    const byUsername = users.find((u) => (u.username || '').toLowerCase() === clean);
    if (byUsername) return byUsername;
    return null;
  }

  if (data.lastCustomerId && data.users[data.lastCustomerId]) {
    return data.users[data.lastCustomerId];
  }

  const nonAdmins = users.filter((u) => u.id !== ADMIN_CHAT_ID);
  if (nonAdmins.length === 1) {
    return nonAdmins[0];
  }

  // Если пока только админ открыл бота, начисляем ему для теста
  if (ADMIN_CHAT_ID && data.users[ADMIN_CHAT_ID]) {
    return data.users[ADMIN_CHAT_ID];
  }

  return null;
}

// --- Настройка Telegram-бота ---
const bot = new Bot(BOT_TOKEN);

bot.command('start', async (ctx) => {
  const data = loadData();
  if (ctx.from) {
    ensureUser(data, ctx.from);
    saveData(data);
  }

  const name = escapeHtml(ctx.from?.first_name || 'солнышко');
  const text =
    `Привет, ${name}! 🌿\n\n` +
    `Добро пожаловать в уютный магазинчик наград за листики.\n` +
    `Нажимай на кнопку ниже, чтобы посмотреть награды и свой баланс!`;

  if (WEBAPP_URL && WEBAPP_URL.startsWith('https://')) {
    const keyboard = new InlineKeyboard().webApp('🌿 Открыть магазинчик', WEBAPP_URL);
    await ctx.reply(text, { reply_markup: keyboard });
  } else {
    await ctx.reply(
      text + '\n\n⚠️ (Админу: добавь публичный HTTPS-адрес WEBAPP_URL в настройки, чтобы здесь появилась кнопка магазина.)'
    );
  }
});

bot.command('myid', async (ctx) => {
  const id = ctx.from?.id;
  await ctx.reply(`Твой Telegram ID: <code>${id}</code>`, { parse_mode: 'HTML' });
});

bot.command('balance', async (ctx) => {
  const data = loadData();
  const senderId = String(ctx.from?.id || '');

  if (ADMIN_CHAT_ID && senderId === ADMIN_CHAT_ID) {
    const customers = Object.values(data.users).filter((u) => u.id !== ADMIN_CHAT_ID);
    if (customers.length === 0) {
      return ctx.reply('Пока никто не открывал бота или магазинчик 🌱');
    }
    const lines = customers.map((u) => {
      const uname = u.username ? ` (@${u.username})` : '';
      return `• ${escapeHtml(u.firstName)}${escapeHtml(uname)}: <b>${u.balance} 🍃</b>`;
    });
    return ctx.reply(`📊 <b>Баланс:</b>\n${lines.join('\n')}`, { parse_mode: 'HTML' });
  }

  const user = ensureUser(data, ctx.from);
  saveData(data);
  return ctx.reply(`Твой баланс: <b>${user.balance} 🍃</b>`, { parse_mode: 'HTML' });
});

async function handleBalanceChange(ctx, mode) {
  const senderId = String(ctx.from?.id || '');
  if (!ADMIN_CHAT_ID) {
    return ctx.reply('⚠️ Сначала укажи ADMIN_CHAT_ID в настройках. Узнать свой ID можно командой /myid.');
  }
  if (senderId !== ADMIN_CHAT_ID) {
    return ctx.reply('Эта команда доступна только администратору 🌿');
  }

  const args = (ctx.match || '').trim().split(/\s+/).filter(Boolean);
  let targetArg = null;
  let amountStr = null;

  if (args.length === 1) {
    amountStr = args[0];
  } else if (args.length >= 2) {
    targetArg = args[0];
    amountStr = args[1];
  } else {
    const cmd = mode === 'set' ? '/set' : mode === 'sub' ? '/sub' : '/add';
    return ctx.reply(`Использование: <code>${cmd} 100</code> или <code>${cmd} @username 100</code>`, {
      parse_mode: 'HTML'
    });
  }

  const amount = parseInt(amountStr, 10);
  if (!Number.isFinite(amount) || (mode !== 'set' && amount === 0) || (mode === 'set' && amount < 0)) {
    return ctx.reply('Укажи целое число листиков, например: <code>/add 500</code> или <code>/set 1000</code>', {
      parse_mode: 'HTML'
    });
  }

  const data = loadData();
  if (ctx.from) {
    ensureUser(data, ctx.from);
  }
  const target = resolveTargetUser(data, targetArg);
  if (!target) {
    return ctx.reply(
      'Не нашёл получателя 🌱\nПопроси девушку сначала нажать /start в этом боте, либо укажи её @username или ID.'
    );
  }

  const delta = mode === 'sub' ? -Math.abs(amount) : mode === 'add' ? amount : amount - target.balance;
  target.balance = Math.max(0, target.balance + delta);
  saveData(data);

  const actionText =
    mode === 'set'
      ? `Установлен баланс ${target.balance} 🍃`
      : delta >= 0
        ? `Начислено +${delta} 🍃`
        : `Списано ${delta} 🍃`;

  await ctx.reply(
    `✅ ${actionText} для <b>${escapeHtml(target.firstName)}</b>.\nТекущий баланс: <b>${target.balance} 🍃</b>`,
    { parse_mode: 'HTML' }
  );

  // Уведомляем получателя, если это не сам админ
  if (target.id !== ADMIN_CHAT_ID) {
    try {
      const userMsg =
        delta >= 0
          ? `🌿 Тебе начислили <b>+${delta} листиков</b>!\nТеперь у тебя: <b>${target.balance} 🍃</b>`
          : `🍂 Твой баланс изменился.\nТекущий баланс: <b>${target.balance} 🍃</b>`;
      await bot.api.sendMessage(target.id, userMsg, { parse_mode: 'HTML' });
    } catch (err) {
      console.error('Не удалось отправить уведомление пользователю:', err.message);
    }
  }
}

bot.command('add', (ctx) => handleBalanceChange(ctx, 'add'));
bot.command('sub', (ctx) => handleBalanceChange(ctx, 'sub'));
bot.command('set', (ctx) => handleBalanceChange(ctx, 'set'));

bot.command('help', async (ctx) => {
  await ctx.reply(
    `🌿 <b>Команды бота:</b>\n` +
      `/start — открыть магазинчик\n` +
      `/balance — посмотреть баланс\n` +
      `/myid — узнать свой Telegram ID\n\n` +
      `<b>Для админа:</b>\n` +
      `/add 500 — начислить любое количество (можно и с минусом: /add -50)\n` +
      `/sub 10 — списать 10 листиков\n` +
      `/set 1000 — установить точный баланс`,
    { parse_mode: 'HTML' }
  );
});

bot.catch((err) => {
  console.error('Ошибка в боте:', err);
});

// --- Настройка Express-сервера (Mini App + API) ---
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function authMiddleware(req, res, next) {
  const initData = req.header('X-Telegram-Init-Data');
  const tgUser = verifyInitData(initData);
  if (!tgUser) {
    return res.status(401).json({ error: 'Неверная авторизация Telegram. Открой приложение через бота.' });
  }
  req.tgUser = tgUser;
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/me', authMiddleware, (req, res) => {
  const data = loadData();
  const user = ensureUser(data, req.tgUser);
  saveData(data);

  const rewards = loadRewards();
  res.json({
    user: {
      id: user.id,
      firstName: user.firstName,
      balance: user.balance,
      orders: user.orders || []
    },
    rewards
  });
});

app.post('/api/buy', authMiddleware, async (req, res) => {
  const { rewardId, note } = req.body || {};
  const rewards = loadRewards();
  const reward = rewards.find((r) => r.id === rewardId);

  if (!reward) {
    return res.status(404).json({ error: 'Награда не найдена' });
  }

  const data = loadData();
  const user = ensureUser(data, req.tgUser);

  if (user.balance < reward.price) {
    return res.status(400).json({ error: 'Недостаточно листиков 🍃' });
  }

  const cleanNote = typeof note === 'string' ? note.trim().slice(0, 200) : '';
  user.balance -= reward.price;

  const order = {
    id: `${Date.now()}`,
    rewardId: reward.id,
    title: reward.title,
    emoji: reward.emoji || '🎁',
    price: reward.price,
    note: cleanNote,
    createdAt: new Date().toISOString()
  };

  user.orders = [order, ...(user.orders || [])].slice(0, 50);
  saveData(data);

  // Отправляем заказ тебе в чат
  if (ADMIN_CHAT_ID) {
    const uname = user.username ? ` (@${escapeHtml(user.username)})` : '';
    const noteLine = cleanNote ? `\n💬 <b>Пожелание:</b> ${escapeHtml(cleanNote)}` : '';
    const adminMsg =
      `🛍 <b>Новый заказ в магазинчике!</b>\n\n` +
      `👤 <b>От:</b> ${escapeHtml(user.firstName)}${uname}\n` +
      `${reward.emoji || '🎁'} <b>Награда:</b> ${escapeHtml(reward.title)}\n` +
      `🍃 <b>Стоимость:</b> ${reward.price} листиков` +
      `${noteLine}\n\n` +
      `💰 <b>Остаток баланса:</b> ${user.balance} 🍃`;

    try {
      await bot.api.sendMessage(ADMIN_CHAT_ID, adminMsg, { parse_mode: 'HTML' });
    } catch (err) {
      console.error('Не удалось отправить заказ админу:', err.message);
    }
  }

  res.json({
    ok: true,
    balance: user.balance,
    order
  });
});

app.listen(PORT, () => {
  console.log(`🌿 Сервер запущен на порту ${PORT}`);
  bot.start({
    onStart: (botInfo) => {
      console.log(`🤖 Бот @${botInfo.username} успешно запущен!`);
    }
  });
});
