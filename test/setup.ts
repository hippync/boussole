import { loadEnv } from "@boussole/db";
import { blockNetwork } from "./no-network.ts";

loadEnv();
blockNetwork();
