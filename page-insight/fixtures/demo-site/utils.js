/* 工具函数（外部脚本）：用于验证跨文件调用解析 */
function formatPrice(cents) {
  return '¥' + (cents / 100).toFixed(2);
}

function calcTotal(items) {
  let total = 0;
  items.forEach(function addItem(item) {
    total += item.price * item.qty;
  });
  return total;
}

var API_CONFIG = {
  base: '/api/v2',
  payPath: '/api/v2/pay',
  timeout: 3000,
  endpoints: { login: '/api/v2/login' }
};

function request(url, options) {
  return fetch(API_CONFIG.base + url, options).then(function parse(res) {
    return res.json();
  });
}