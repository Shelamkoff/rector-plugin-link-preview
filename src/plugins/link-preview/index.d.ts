import type {} from './locale/keys.js'
/**
 * Create an immutable Link Preview block definition with optional asynchronous metadata resolution.
 * @param {{fetchMeta?:(url:string,context:{signal:AbortSignal})=>Promise<{title?:string,description?:string,image?:string,favicon?:string,domain?:string}>,injectStyles?:boolean,css?:string}} [config]
 * @returns {BlockPluginDefinition<LinkPreviewData>}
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
}): BlockPluginDefinition<LinkPreviewData>;
import type { LinkPreviewData } from '@shelamkoff/rector-model/shared/blockDataTypes.js';
import type { BlockPluginDefinition } from '@shelamkoff/rector-model/plugin-kit/types.js';
