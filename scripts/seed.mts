// Fills an empty shop with its starting products and settings:
//
//   npm run seed
//
// The site does this by itself the first time anyone opens the shop, so this is
// only for a new database that should be complete before the first visitor
// arrives. It never changes a product that is already there, and it does not
// make the maker's account: that is `npm run maker`.
//
// With the built-in database on this computer, stop the site first (npm run
// stop): two programs cannot safely open the same database folder.
import { loadSettings } from './settings.mts';

loadSettings();

const { listProducts } = await import('../src/lib/catalog');
const { closeDb } = await import('../src/db/index');

const products = await listProducts();
await closeDb();

const place = process.env.DATABASE_URL ? 'The hosted database' : 'The database on this computer';
const onShelf = products.filter((product) => product.active).length;
console.log(`${place} has ${products.length} products, ${onShelf} of them on the shelf. The shop is ready.`);
// The connection would otherwise keep this process waiting.
process.exit(0);
