// 页面主逻辑（外部脚本）
var App = {
  state: { user: { name: 'demo' }, token: null },
  saveToken: function (token) {
    App.state.token = token;
    window.__APP__.auth.token = token;
    localStorage.setItem('demo_token', token);
  },
  onSubmit: function (form) {
    return validateForm(form);
  }
};

window.__APP__ = { auth: { token: 'secret-token-abc123', level: 3 } };

function validateForm(form) {
  if (!form.amount) return 'empty';
  return 'ok';
}

function submitOrder(order) {
  var status = validateForm(order);
  if (status !== 'ok') return;
  var total = calcTotal(order.items);
  var priceText = formatPrice(total);
  request('/pay', { method: 'POST' }).then(function onPaid(res) {
    showResult(res);
  });
  App.saveToken('new-token');
  return priceText;
}

function showResult(res) {
  document.getElementById('result').textContent = '支付结果: ' + res.status;
}

function handleClick(evt) {
  submitOrder({ amount: 100, items: [{ price: 2500, qty: 2 }] });
}

var button = document.getElementById('submit-btn');
button.addEventListener('click', handleClick);

setTimeout(function initLater() {
  console.log('init later', API_CONFIG.timeout);
}, 500);

window.onload = function onLoaded() {
  showResult({ status: 'ready' });
};