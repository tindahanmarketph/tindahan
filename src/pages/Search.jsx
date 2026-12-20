import { Link } from "react-router-dom";
import { CATEGORIES } from "../lib/categories";
import CategoryIcon, {
  CategoryIconSprite,
  hasCategoryIcon
} from "../components/CategoryIcon";

/* Emojis conservés uniquement en secours pour une catégorie sans icône dessinée. */
const fallbackEmoji = "✨";

export default function SearchPage() {
  return (
    <main className="mobile-search-page clean-mobile-search-page">
      <section className="mobile-category-grid">
        <CategoryIconSprite />
        {CATEGORIES.map((category) => (
          <Link
            key={category.id}
            to={`/?category=${category.id}`}
            className="mobile-category-card"
          >
            <strong>{category.label}</strong>

            <span className="mobile-category-emoji">
              {hasCategoryIcon(category.id) ? (
                <CategoryIcon id={category.id} />
              ) : (
                category.icon || fallbackEmoji
              )}
            </span>
          </Link>
        ))}
      </section>
    </main>
  );
}