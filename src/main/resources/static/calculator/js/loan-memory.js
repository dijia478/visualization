(function () {
    "use strict";
    const key = "wanhuloutai.mortgage.v1";
    const amountValid = value => Number.isFinite(value) && value >= 0 && Number(value.toFixed(6)) === value;
    const rateValid = value => Number.isFinite(value) && value >= 0 && value <= 30 && Number(value.toFixed(3)) === value;
    const optionValid = value => value === 1 || value === 2;
    function dateValid(value) {
        if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
        const date = new Date(value);
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }

    // 只保留可编辑的表单值，自动利率在下次计算时重新取得。
    function formValues(loan) {
        if (!loan) return null;
        const { amount, year, rate, type, firstPaymentDate, rateMode, rateAdjustmentDay, repricingMonths, prepaymentList } = loan;
        if (!Number.isInteger(amount) || amount < 1 || !Number.isInteger(year) || year < 1 || year > 30 ||
            !rateValid(rate) || !optionValid(type) || !dateValid(firstPaymentDate) || firstPaymentDate > "2059-12-31" ||
            !["LPR", "FIXED"].includes(rateMode) || !optionValid(rateAdjustmentDay) ||
            ![3, 6, 12].includes(repricingMonths) || !Array.isArray(prepaymentList)) return null;
        const excluded = loan.excludedPrepayments;
        if (excluded !== undefined && (!Array.isArray(excluded) || prepaymentList.length)) return null;
        const rows = [];
        for (const row of excluded || prepaymentList) {
            if (!row) return null;
            const { prepaymentDate, repayment, newRate, newType, repaymentType } = row;
            if (!dateValid(prepaymentDate) || !amountValid(repayment) || (newRate !== null && !rateValid(newRate)) ||
                !optionValid(newType) || !optionValid(repaymentType)) {
                if (excluded) continue;
                return null;
            }
            rows.push({ prepaymentDate, repayment, newRate, newType, repaymentType });
        }
        const values = { amount, year, rate, type, firstPaymentDate, rateMode, rateAdjustmentDay, repricingMonths, prepaymentList: [] };
        if (excluded) values.excludedPrepayments = rows;
        else values.prepaymentList = rows;
        return values;
    }

    function load(storage) {
        const raw = storage.getItem(key);
        if (!raw) return null;
        try {
            return formValues(JSON.parse(raw));
        } catch (error) {
            if (error instanceof SyntaxError) return null;
            throw error;
        }
    }
    function save(storage, loan) {
        const values = formValues(loan);
        if (!values) throw new TypeError("贷款信息格式不完整");
        storage.setItem(key, JSON.stringify(values));
        return values;
    }

    const api = { load, save, clear: storage => storage.removeItem(key) };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else window.LoanMemory = api;
})();
