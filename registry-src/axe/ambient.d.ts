declare module "@axe-core/playwright" {
  export default class AxeBuilder {
    constructor(options: { page: object });
    withTags(tags: string[]): this;
    analyze(): Promise<{
      violations: {
        id: string;
        impact?: string | null;
        help: string;
        helpUrl: string;
        nodes: { target: (string | string[])[] }[];
      }[];
    }>;
  }
}
