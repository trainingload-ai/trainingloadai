import { describe, expect, it } from "vitest";
import {
  FREE_WEB_OFFER,
  itemListComparisonSchema,
  itemListSchema,
  webApplicationSchema,
} from "@/lib/seo-schema";

describe("seo-schema helpers", () => {
  it("includes a default free Offer in webApplicationSchema", () => {
    const schema = webApplicationSchema({
      id: "https://www.trainingload.ai/vdot-calculator#app",
      url: "https://www.trainingload.ai/vdot-calculator",
      name: "VDOT Calculator",
      description: "Calculate running paces from VDOT.",
      applicationCategory: "HealthApplication",
      featureList: ["VDOT score", "Training paces"],
    });

    expect(schema).toMatchObject({
      "@type": "WebApplication",
      isAccessibleForFree: true,
      offers: FREE_WEB_OFFER,
      featureList: ["VDOT score", "Training paces"],
    });
  });

  it("allows custom offers in webApplicationSchema", () => {
    const customOffer = {
      "@type": "Offer",
      price: "9.99",
      priceCurrency: "USD",
    };
    const schema = webApplicationSchema({
      id: "https://www.trainingload.ai/example#app",
      url: "https://www.trainingload.ai/example",
      name: "Example App",
      description: "Example description.",
      applicationCategory: "HealthApplication",
      offers: customOffer,
    });

    expect(schema.offers).toEqual(customOffer);
  });

  it("emits summary ListItem entries in itemListSchema without nested SoftwareApplication nodes", () => {
    const schema = itemListSchema({
      id: "https://www.trainingload.ai/tools#tools",
      items: [
        {
          name: "VDOT Calculator",
          description: "Calculate training paces.",
          url: "https://www.trainingload.ai/vdot-calculator",
        },
      ],
    });

    expect(schema).toEqual({
      "@type": "ItemList",
      "@id": "https://www.trainingload.ai/tools#tools",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "VDOT Calculator",
          description: "Calculate training paces.",
          url: "https://www.trainingload.ai/vdot-calculator",
        },
      ],
    });
  });

  it("emits Thing items in itemListComparisonSchema instead of incomplete SoftwareApplication nodes", () => {
    const schema = itemListComparisonSchema({
      id: "https://www.trainingload.ai/alternatives#comparison",
      name: "Training Platforms Comparison",
      description: "Neutral platform overview.",
      items: [
        {
          name: "Trainingload.ai",
          description: "Endurance training load analysis.",
          url: "https://www.trainingload.ai/",
          strengths: ["PMC chart", "AI workout review"],
          bestFor: "Self-coached endurance athletes",
        },
      ],
    });

    expect(schema).toEqual({
      "@type": "ItemList",
      "@id": "https://www.trainingload.ai/alternatives#comparison",
      name: "Training Platforms Comparison",
      description: "Neutral platform overview.",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          item: {
            "@type": "Thing",
            name: "Trainingload.ai",
            description: "Endurance training load analysis.",
            url: "https://www.trainingload.ai/",
            disambiguatingDescription: "Self-coached endurance athletes",
          },
        },
      ],
    });
  });
});
