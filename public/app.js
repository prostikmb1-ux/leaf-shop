const tg = window.Telegram?.WebApp;

if (tg) {
  tg.ready();
  tg.expand();
  if (tg.colorScheme === 'dark') {
    document.body.classList.add('dark');
  }
}

const state = {
  user: null,
  rewards: [],
  orders: [],
  category: 'Все',
  selectedReward: null
};

const els = {
  greeting: document.getElementById('greeting'),
  balance: document.getElementById('balance'),
  categories: document.getElementById('categories'),
  rewardsList: document.getElementById('rewards-list'),
  ordersList: document.getElementById('orders-list'),
  tabShop: document.getElementById('tab-shop'),
  tabOrders: document.getElementById('tab-orders'),
  modal: document.getElementById('buy-modal'),
  modalEmoji: document.getElementById('modal-emoji'),
  modalTitle: document.getElementById('modal-title'),
  modalDesc: document.getElementById('modal-desc'),
  modalPrice: document.getElementById('modal-price'),
  modalAfter: document.getElementById('modal-after'),
  orderNote: document.getElementById('order-note'),
  modalCancel: document.getElementById('modal-cancel'),
  modalConfirm: document.getElementById('modal-confirm'),
  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(text) {
  els.toast.textContent = text;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 3200);
}

function haptic(type = 'light') {
  try {
    if (type === 'success' || type === 'error') {
      tg?.HapticFeedback?.notificationOccurred(type);
    } else {
      tg?.HapticFeedback?.impactOccurred(type);
    }
  } catch {
    // ignore
  }
}

async function api(path, options = {}) {
  const initData = tg?.initData || '';
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': initData,
      ...(options.headers || {})
    }
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Произошла ошибка');
  }
  return data;
}

function renderHeader() {
  if (!state.user) return;
  els.greeting.textContent = `Привет, ${state.user.firstName}! 🌿`;
  els.balance.textContent = state.user.balance;
}

function renderCategories() {
  const cats = ['Все', ...new Set(state.rewards.map((r) => r.category).filter(Boolean))];
  els.categories.innerHTML = '';
  cats.forEach((cat) => {
    const btn = document.createElement('button');
    btn.className = `cat-pill ${state.category === cat ? 'active' : ''}`;
    btn.textContent = cat;
    btn.onclick = () => {
      haptic('light');
      state.category = cat;
      renderCategories();
      renderRewards();
    };
    els.categories.appendChild(btn);
  });
}

function renderRewards() {
  const filtered =
    state.category === 'Все'
      ? state.rewards
      : state.rewards.filter((r) => r.category === state.category);

  if (filtered.length === 0) {
    els.rewardsList.innerHTML = '<div class="empty-state">В этой категории пока пусто 🌱</div>';
    return;
  }

  const balance = state.user?.balance ?? 0;
  els.rewardsList.innerHTML = '';

  filtered.forEach((reward) => {
    const canAfford = balance >= reward.price;
    const card = document.createElement('div');
    card.className = 'reward-card';

    card.innerHTML = `
      <div class="reward-emoji">${reward.emoji || '🎁'}</div>
      <div class="reward-body">
        <h3 class="reward-title"></h3>
        <p class="reward-desc"></p>
        <div class="reward-footer">
          <span class="price-badge">${reward.price} 🍃</span>
          <button class="buy-btn" ${canAfford ? '' : 'disabled'}>
            ${canAfford ? 'Купить' : 'Мало 🍃'}
          </button>
        </div>
      </div>
    `;

    card.querySelector('.reward-title').textContent = reward.title;
    card.querySelector('.reward-desc').textContent = reward.description || '';
    const btn = card.querySelector('.buy-btn');
    if (canAfford) {
      btn.onclick = () => openBuyModal(reward);
    }

    els.rewardsList.appendChild(card);
  });
}

function renderOrders() {
  if (!state.orders || state.orders.length === 0) {
    els.ordersList.innerHTML =
      '<div class="empty-state">У тебя пока нет покупок 🌸<br>Выбери первую награду во вкладке «Награды»!</div>';
    return;
  }

  els.ordersList.innerHTML = '';
  state.orders.forEach((order) => {
    const date = new Date(order.createdAt);
    const formatted = date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });

    const card = document.createElement('div');
    card.className = 'order-card';
    card.innerHTML = `
      <div class="order-emoji">${order.emoji || '🎁'}</div>
      <div class="order-info">
        <h3 class="order-title"></h3>
        <div class="order-meta">${order.price} 🍃 • ${formatted}</div>
      </div>
    `;
    card.querySelector('.order-title').textContent = order.title;

    if (order.note) {
      const noteEl = document.createElement('p');
      noteEl.className = 'order-note';
      noteEl.textContent = `💬 ${order.note}`;
      card.querySelector('.order-info').appendChild(noteEl);
    }

    els.ordersList.appendChild(card);
  });
}

function openBuyModal(reward) {
  haptic('medium');
  state.selectedReward = reward;
  els.modalEmoji.textContent = reward.emoji || '🎁';
  els.modalTitle.textContent = reward.title;
  els.modalDesc.textContent = reward.description || '';
  els.modalPrice.textContent = `${reward.price} 🍃`;
  els.modalAfter.textContent = `${Math.max(0, state.user.balance - reward.price)} 🍃`;
  els.orderNote.value = '';
  els.modalConfirm.disabled = false;
  els.modalConfirm.textContent = `Купить за ${reward.price} 🍃`;
  els.modal.classList.remove('hidden');
}

function closeBuyModal() {
  els.modal.classList.add('hidden');
  state.selectedReward = null;
}

els.modalCancel.onclick = closeBuyModal;
els.modal.onclick = (e) => {
  if (e.target === els.modal) closeBuyModal();
};

els.modalConfirm.onclick = async () => {
  if (!state.selectedReward) return;
  els.modalConfirm.disabled = true;
  els.modalConfirm.textContent = 'Оформляем...';

  try {
    const res = await api('/api/buy', {
      method: 'POST',
      body: JSON.stringify({
        rewardId: state.selectedReward.id,
        note: els.orderNote.value
      })
    });

    state.user.balance = res.balance;
    state.orders = [res.order, ...state.orders];
    haptic('success');
    closeBuyModal();
    renderHeader();
    renderRewards();
    renderOrders();
    showToast(`Заказ «${res.order.title}» отправлен! 🌿`);
  } catch (err) {
    haptic('error');
    showToast(err.message);
    els.modalConfirm.disabled = false;
    els.modalConfirm.textContent = `Купить за ${state.selectedReward.price} 🍃`;
  }
};

document.querySelectorAll('.tab').forEach((tabBtn) => {
  tabBtn.onclick = () => {
    haptic('light');
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tabBtn.classList.add('active');
    const target = tabBtn.dataset.tab;
    els.tabShop.classList.toggle('hidden', target !== 'shop');
    els.tabOrders.classList.toggle('hidden', target !== 'orders');
  };
});

async function init() {
  if (!tg?.initData) {
    els.rewardsList.innerHTML =
      '<div class="empty-state">Открой этот магазинчик через кнопку в Telegram-боте 🌿</div>';
    return;
  }

  try {
    const data = await api('/api/me');
    state.user = data.user;
    state.orders = data.user.orders || [];
    state.rewards = data.rewards || [];
    renderHeader();
    renderCategories();
    renderRewards();
    renderOrders();
  } catch (err) {
    els.rewardsList.innerHTML = `<div class="empty-state">Ошибка: ${err.message}</div>`;
  }
}

init();
