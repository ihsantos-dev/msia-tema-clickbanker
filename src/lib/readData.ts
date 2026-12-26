/**
 * Leitura síncrona dos JSONs públicos de fallback, empacotados pelo Vite.
 * Não usa filesystem Node: compatível com Cloudflare Workers.
 *
 * Dados operacionais e pessoais (leads, cliques e envios) não entram neste mapa;
 * esses registros pertencem exclusivamente ao D1.
 */
import affiliateProducts from '../data/affiliateProducts.json';
import authors from '../data/authors.json';
import categories from '../data/categories.json';
import contato from '../data/contato.json';
import featuredProducts from '../data/featuredProducts.json';
import home from '../data/home.json';
import landingPages from '../data/landingPages.json';
import menu from '../data/menu.json';
import pluginRegistry from '../data/pluginRegistry.json';
import pluginVersions from '../data/pluginVersions.json';
import pluginsConfig from '../data/pluginsConfig.json';
import privacy from '../data/privacy.json';
import products from '../data/products.json';
import promoBar from '../data/promoBar.json';
import redirects from '../data/redirects.json';
import siteConfig from '../data/siteConfig.json';
import sobre from '../data/sobre.json';
import terms from '../data/terms.json';
import version from '../data/version.json';

const DATA: Record<string, unknown> = {
  'affiliateProducts.json': affiliateProducts,
  'authors.json': authors,
  'categories.json': categories,
  'contato.json': contato,
  'featuredProducts.json': featuredProducts,
  'home.json': home,
  'landingPages.json': landingPages,
  'menu.json': menu,
  'pluginRegistry.json': pluginRegistry,
  'pluginVersions.json': pluginVersions,
  'pluginsConfig.json': pluginsConfig,
  'privacy.json': privacy,
  'products.json': products,
  'promoBar.json': promoBar,
  'redirects.json': redirects,
  'siteConfig.json': siteConfig,
  'sobre.json': sobre,
  'terms.json': terms,
  'version.json': version,
};

export function readData<T = any>(filename: string, fallback: T = {} as T): T {
  const value = DATA[filename];
  return value === undefined ? fallback : value as T;
}
