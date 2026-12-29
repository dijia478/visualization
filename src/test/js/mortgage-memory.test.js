const { test } = require("node:test");
const assert = require("node:assert/strict");
const memory = require("../../main/resources/static/calculator/js/loan-memory.js");

const key = "wanhuloutai.mortgage.v1";
const loan = {
    amount: 86, year: 20, rate: 4.125, type: 2, firstPaymentDate: "2024-02-29",
    rateMode: "LPR", rateAdjustmentDay: 2, repricingMonths: 6,
    prepaymentList: [
        { prepaymentDate: "2025-07-14", repayment: 2.000001, newRate: null, newType: 2, repaymentType: 1 },
        { prepaymentDate: "2025-07-14", repayment: 0, newRate: 0, newType: 1, repaymentType: 2 },
    ],
};

function storage() {
    const values = new Map();
    return {
        getItem: name => values.get(name) ?? null,
        setItem: (name, value) => values.set(name, value),
        removeItem: name => values.delete(name),
    };
}

test("只记住表单输入，保留提前还款金额精度、同日记录和自动或手动利率", () => {
    const store = storage();
    assert.equal(memory.load(store), null);
    memory.save(store, {
        ...loan, firstHouse: 1, repricingInterestMode: "SPLIT_30_360", totalInterest: 123,
        prepaymentList: loan.prepaymentList.map(row => ({ ...row, effectiveMonth: 4 })),
    });
    assert.deepEqual(JSON.parse(store.getItem(key)), loan);
    assert.deepEqual(memory.load(store), loan);
});

test("覆盖和清除只影响本计算器，固定利率且没有提前还款也可恢复", () => {
    const store = storage();
    const fixed = { ...loan, rateMode: "FIXED", rate: 0, prepaymentList: [] };
    store.setItem("other", "keep");
    memory.save(store, loan);
    memory.save(store, fixed);
    assert.deepEqual(memory.load(store), fixed);
    memory.clear(store);
    assert.equal(store.getItem(key), null);
    assert.equal(store.getItem("other"), "keep");
});

test("未计入的有效记录单独保存，不能混入计算列表或把未填的利率记成零", () => {
    const store = storage();
    const payment = { ...loan.prepaymentList[0], prepaymentDate: "2060-02-29" };
    const excludedPrepayments = [payment, { ...payment, newRate: NaN }, { ...payment, repayment: NaN }];
    memory.save(store, { ...loan, prepaymentList: [], excludedPrepayments });
    assert.deepEqual(memory.load(store), { ...loan, prepaymentList: [], excludedPrepayments: [payment] });
    memory.save(store, loan);
    assert.deepEqual(memory.load(store), loan);
});

test("本机记录损坏、缺字段、日期无效或选项越界时不恢复", () => {
    const store = storage();
    store.setItem(key, "{");
    assert.equal(memory.load(store), null);
    for (const invalid of [
        null, {}, { ...loan, year: 31 }, { ...loan, amount: "100" }, { ...loan, amount: 1.0000001 },
        { ...loan, amount: 100.000001 }, { ...loan, amount: 0 }, { ...loan, amount: -1 },
        { ...loan, rateMode: "unknown" }, { ...loan, firstPaymentDate: "2023-02-29" },
        { ...loan, firstPaymentDate: "2060-01-01" }, { ...loan, excludedPrepayments: loan.prepaymentList },
        { ...loan, prepaymentList: [], excludedPrepayments: "invalid" },
        { ...loan, prepaymentList: [null] },
        { ...loan, prepaymentList: [{ ...loan.prepaymentList[0], newRate: -1 }] },
    ]) {
        store.setItem(key, JSON.stringify(invalid));
        assert.equal(memory.load(store), null);
    }
});

test("浏览器禁止访问存储时，调用方可以捕获异常并提示用户", () => {
    const blocked = { getItem() { throw new Error("storage denied"); } };
    assert.throws(() => memory.load(blocked), /storage denied/);
});
