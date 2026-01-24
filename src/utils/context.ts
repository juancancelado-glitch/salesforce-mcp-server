import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContext {
    accessToken: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export const getAccessToken = (): string => {
    const store = requestContext.getStore();
    if (!store) {
        throw new Error("Access Token not found in context. Ensure the request is authenticated.");
    }
    return store.accessToken;
};
