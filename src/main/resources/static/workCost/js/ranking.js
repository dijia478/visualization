// 首次提交必须在分数写入前拿到 Cookie。让同源窗口按确认顺序完成这两个请求。
const WorkRanking = (() => {
    "use strict";

    const key = "workCost.rank";
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(key) : null;
    const timeout = 15000;

    function onChange(invalidate) {
        if (channel) channel.onmessage = invalidate;
        else window.addEventListener("storage", e => {
            if (e.key === key && e.newValue) invalidate();
        });
        window.addEventListener("pageshow", e => {
            if (e.persisted) invalidate();
        });
    }

    function notify() {
        // 只通知其他窗口丢弃旧回执，不传用户资料、分数或标识。
        if (channel) return channel.postMessage("updated");
        try {
            localStorage.setItem(key, "updated");
            localStorage.removeItem(key);
        } catch {
            // 禁用本地存储时不影响已经成功的写入。
        }
    }

    // 未提供 Web Locks 的内置浏览器用 IndexedDB 的读写事务争用同一位置。
    // 只暂存过期时间，避免窗口被关闭后阻塞后续提交。
    function reserve(db, release) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction("pending", "readwrite");
            const store = tx.objectStore("pending");
            const get = store.get(key);
            let until;
            get.onsuccess = () => {
                if (release) {
                    if (get.result === release) store.delete(key);
                } else if (!get.result || get.result <= Date.now()) {
                    until = Date.now() + timeout + 1000;
                    store.put(until, key);
                }
            };
            tx.oncomplete = () => resolve(until);
            tx.onabort = () => reject(tx.error);
        });
    }

    async function serialize(action) {
        if (navigator.locks) return navigator.locks.request(key, action);
        const db = await new Promise((resolve, reject) => {
            const open = indexedDB.open(key, 1);
            open.onupgradeneeded = () => open.result.createObjectStore("pending");
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
        });
        try {
            let until;
            while (!(until = await reserve(db))) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            try {
                return await action();
            } finally {
                await reserve(db, until);
            }
        } finally {
            db.close();
        }
    }

    async function submit(body) {
        return serialize(async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeout);
            const options = {method: "POST", signal: controller.signal};
            try {
                const init = await fetch("/workCost/save/visitor", options);
                if (!init.ok || (await init.json()).data !== true) throw new Error();
                const response = await fetch("/workCost/save", {
                    ...options, headers: {"Content-Type": "application/json", "X-WorkCost-Prepared": "1"}, body,
                });
                if (response.status === 428) return {code: 428};
                const receipt = await response.json();
                if (!response.ok) throw new Error();
                if (receipt.code === 200 && receipt.data) notify();
                return receipt;
            } finally {
                clearTimeout(timer);
            }
        });
    }

    return {submit, onChange};
})();
