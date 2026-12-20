import { apiInitializer } from "discourse/lib/api";
import Category from "discourse/models/category";
import I18n from "discourse-i18n";

// Shows a category's Topic Template as placeholder (watermark) text in the
// composer instead of inserting it as editable text.
//
// Uses Discourse's official composer hooks (transformers) rather than
// patching core classes, so it keeps working as the composer changes.

const KEY_SCOPE = "topic_template_placeholders";

function indicator() {
  return settings.topic_template_placeholder_indicator || "[placeholder]";
}

// Returns the placeholder text for a category, or null when that category's
// template should be inserted as normal editable text.
function placeholderFor(categoryId) {
  if (!categoryId) {
    return null;
  }

  const template = Category.findById(categoryId)?.topic_template;
  if (!template || !template.trim()) {
    return null;
  }

  const mark = indicator();
  if (template.startsWith(mark)) {
    return template.slice(mark.length).replace(/^\s+/, "");
  }

  return settings.display_all_topic_templates_as_placeholders
    ? template
    : null;
}

// The composer passes its placeholder through Discourse's translation lookup,
// so the template text is registered as a translation under its own key.
function translationKeyFor(categoryId, text) {
  const locale = I18n.currentLocale();
  const translations = (I18n.translations[locale] ||= {});
  const js = (translations.js ||= {});
  const scope = (js[KEY_SCOPE] ||= {});

  // Stop "%{...}" in the template being treated as a translation variable.
  scope[`category_${categoryId}`] = text.replace(/%\{/g, "%\u200B{");

  return `${KEY_SCOPE}.category_${categoryId}`;
}

export default apiInitializer((api) => {
  // 1. Show the template as the composer's placeholder text.
  api.registerValueTransformer(
    "composer-editor-reply-placeholder",
    ({ value, context }) => {
      // Core passes the composer service here; the composer itself is its
      // `model`. Accept either, in case that changes.
      const model = context?.model?.model ?? context?.model;
      if (!model) {
        return value;
      }

      const creatingTopic = model.action === "createTopic";
      if (!creatingTopic) {
        // Replies only get a placeholder when the theme setting allows it.
        if (settings.only_apply_on_first_post || model.action !== "reply") {
          return value;
        }
      }

      const categoryId = creatingTopic
        ? model.categoryId
        : (model.topic?.category_id ?? model.topic?.category?.id);

      const text = placeholderFor(categoryId);
      return text ? translationKeyFor(categoryId, text) : value;
    }
  );

  // 2. Stop core inserting that same template as editable text.
  api.registerBehaviorTransformer(
    "composer-apply-topic-template",
    ({ next, context: { composer, categoryId } }) => {
      next();

      const template = Category.findById(categoryId)?.topic_template;
      if (
        template &&
        placeholderFor(categoryId) !== null &&
        composer.reply === template
      ) {
        composer.set("reply", "");
        composer.set("originalText", "");
      }
    }
  );
});
