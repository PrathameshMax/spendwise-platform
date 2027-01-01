// Alice's demo month as plain data: categories, budgets and transactions.
// Pure functions, no network: demo-data.mjs sends what these return.

export const CATEGORIES = ['Groceries', 'Dining', 'Transport', 'Shopping', 'Utilities', 'Entertainment', 'Salary'];

// Monthly limits; Dining is set to go over, the others stay under
export const BUDGETS = {
  Groceries: 8000,
  Dining: 3000,
  Transport: 2500,
  Shopping: 5000,
  Utilities: 4000,
  Entertainment: 1500,
};

// One month of activity: day of the month, category, amount in INR, description
const MONTH = [
  [1, 'Salary', 85000, 'Salary'],
  [2, 'Groceries', 1850, 'BigBasket order'],
  [3, 'Transport', 350, 'Uber'],
  [4, 'Dining', 650, 'Swiggy'],
  [5, 'Utilities', 1450, 'Electricity bill'],
  [6, 'Shopping', 2499, 'Amazon'],
  [7, 'Dining', 480, 'Zomato'],
  [8, 'Transport', 420, 'Ola'],
  [9, 'Groceries', 2100, 'BigBasket order'],
  [10, 'Utilities', 799, 'Broadband'],
  [11, 'Dining', 1200, 'Dinner with friends'],
  [12, 'Transport', 280, 'Metro card recharge'],
  [13, 'Entertainment', 649, 'Netflix'],
  [14, 'Dining', 390, 'Swiggy'],
  [15, 'Utilities', 399, 'Mobile recharge'],
  [16, 'Groceries', 1650, 'D-Mart'],
  [17, 'Entertainment', 500, 'Movie tickets'],
  [18, 'Dining', 720, 'Zomato'],
  [19, 'Transport', 510, 'Uber'],
  [20, 'Shopping', 1299, 'Myntra'],
  [21, 'Dining', 560, 'Cafe'],
  [22, 'Utilities', 650, 'Gas cylinder'],
  [23, 'Groceries', 1900, 'BigBasket order'],
  [25, 'Transport', 300, 'Rapido'],
  [26, 'Dining', 900, 'Swiggy'],
  [27, 'Entertainment', 199, 'Spotify'],
];

const pad = (n) => String(n).padStart(2, '0');

// The last full month and the current month, as 'YYYY-MM'
export function months(today) {
  const previous = today.month === 1 ? [today.year - 1, 12] : [today.year, today.month - 1];
  return {
    previous: `${previous[0]}-${pad(previous[1])}`,
    current: `${today.year}-${pad(today.month)}`,
  };
}

// The transactions of one month; only days up to lastDay, since the API refuses future dates
export function transactions(month, lastDay = 31) {
  return MONTH.filter(([day]) => day <= lastDay).map(([day, category, amount, description]) => ({
    category,
    amount,
    description,
    type: category === 'Salary' ? 'INCOME' : 'EXPENSE',
    transactionDate: `${month}-${pad(day)}`,
  }));
}

// Everything for a given date (today = { year, month, day }, in UTC like the services)
export function plan(today) {
  const { previous, current } = months(today);
  return {
    months: [previous, current],
    transactions: {
      [previous]: transactions(previous),
      [current]: transactions(current, today.day),
    },
  };
}
