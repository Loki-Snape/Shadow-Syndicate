(function () {
  const hintBox = document.getElementById('hint-box');
  const hintText = document.getElementById('hint-text');

  if (!hintBox || !hintText || !hintBox.dataset.hints) {
    return;
  }

  let hints;
  try {
    hints = JSON.parse(hintBox.dataset.hints);
  } catch (err) {
    return;
  }

  if (!Array.isArray(hints) || hints.length < 2) {
    return;
  }

  function shuffle(indices) {
    const arr = indices.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  let currentIndex = 0;
  let queue = shuffle(
    Array.from({ length: hints.length - 1 }, function (_, i) {
      return i + 1;
    })
  );

  function showNextHint() {
    if (queue.length === 0) {
      queue = shuffle(
        Array.from({ length: hints.length }, function (_, i) {
          return i;
        })
      );
      if (queue[0] === currentIndex) {
        const swapIndex = 1 + Math.floor(Math.random() * (queue.length - 1));
        const tmp = queue[0];
        queue[0] = queue[swapIndex];
        queue[swapIndex] = tmp;
      }
    }

    currentIndex = queue.shift();
    hintText.textContent = hints[currentIndex];
  }

  setTimeout(function () {
    showNextHint();
    setInterval(showNextHint, 5000);
  }, 6000);
})();
