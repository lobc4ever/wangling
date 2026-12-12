// Injected into game.js. The first Creator scene references all five maps.
function __initApp() {
  const names = ['PACKS'];
  let loaded = 0;
  const failures = [];
  let prompting = false;
  function retry() {
    if (prompting || !failures.length) return;
    prompting = true;
    wx.hideLoading();
    wx.showModal({
      title: '未能载入山河卷', content: '请检查网络后重试', showCancel: false, confirmText: '重试',
      success() {
        prompting = false;
        wx.showLoading({ title: '重新载入', mask: true });
        failures.splice(0).forEach(load);
      },
    });
  }
  function load(name) {
    wx.loadSubpackage({
      name,
      success() {
        loaded++;
        if (loaded === names.length) {
          wx.hideLoading();
          startCreator();
        } else if (!prompting) {
          wx.showLoading({ title: '展卷 ' + loaded + '/' + names.length, mask: true });
        }
      },
      fail() {
        failures.push(name);
        retry();
      },
    });
  }
  wx.showLoading({ title: '载入山河卷', mask: true });
  names.forEach(load);
}
