const STORAGE_KEY = "mininet-web-session";

function readSession() {
    try {
        return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || null;
    } catch {
        return null;
    }
}

export const session = {
    current: readSession(),

    get token() {
        return this.current?.token || null;
    },

    get user() {
        return this.current?.user || null;
    },

    save(value) {
        this.current = value;
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    },

    clear() {
        this.current = null;
        sessionStorage.removeItem(STORAGE_KEY);
    }
};