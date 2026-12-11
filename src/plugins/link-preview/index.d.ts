import type {} from './locale/keys.js'
/**
 * Create an immutable Link Preview block definition with optional asynchronous metadata resolution.
 * @param {{fetchMeta?:(url:string,context:{signal:AbortSignal})=>Promise<{title?:string,description?:string,image?:string,favicon?:string,domain?:string}>,injectStyles?:boolean,css?:string}} [config]
 * @returns {import('../../plugin-kit/types.js').BlockPluginDefinition<any>}
 */
export function createLinkPreviewPlugin(config?: {
    fetchMeta?: (url: string, context: {
        signal: AbortSignal;
    }) => Promise<{
        title?: string;
        description?: string;
        image?: string;
        favicon?: string;
        domain?: string;
    }>;
    injectStyles?: boolean;
    css?: string;
}): import("@shelamkoff/rector-model/plugin-kit/types.js").BlockPluginDefinition<any>;
