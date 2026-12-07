// Пример своего цеха: «Радар». Каждый такт смотрит на все машины и находит самую быструю.
// Скопируйте файл в src/custom/ — блок «Радар» появится на схеме «Системы» слева вверху, по связи от
// исполнителя к нему побежит импульс каждый такт, а время его работы профайлер посчитает в строке «физика».
// Подробно: docs/как-добавить-цех.md
import { defineWorkshop } from '@/core/custom';

let count = 0;
let best = { name: '—', kmh: 0 };
let warned = 0;

defineWorkshop({
  id: 'radar', // латиницей, без пробелов
  title: 'Радар',
  sub: 'скорость машин',
  stage: 2, // цех построен с этапа 2 (раньше машин нет)
  phase: 'physics', // в какой строке профайлера считать его время
  tick(c) {
    const cars = c.cars();
    count = cars.length;
    best = { name: '—', kmh: 0 };
    for (const car of cars) {
      const kmh = Math.round(car.speed * 3.6);
      if (kmh > best.kmh) best = { name: car.name, kmh };
    }
    // не чаще раза в 2 секунды: такт идёт 30 раз в секунду, консоль иначе утонет
    if (best.kmh > 40 && c.tick - warned > 60) {
      warned = c.tick;
      c.log(`Радар: ${best.name} едет ${best.kmh} км/ч`, 'warn');
    }
  },
  info: () => [`машин: ${count}`, best.kmh ? `быстрее всех: ${best.name} ${best.kmh} км/ч` : 'все стоят'],
});
