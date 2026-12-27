<script setup lang="ts">
import { computed } from "vue";

import { useMotionPrefs } from "~/composables/useMotionPrefs";
import { useSiteSettings } from "~/composables/useSiteSettings";
import { siteConfig } from "~~/site.config";
import type { HomePayload } from "~/types/pages/homepage";

const { data } = await useFetch("/api/home-data", {
  headers: getInternalRequestHeaders(),
});

const payload = computed(() => data.value?.data as HomePayload);
const { reduced } = useMotionPrefs();

const { siteSettings } = useSiteSettings();
const siteName = computed(() => siteSettings.value?.siteName || siteConfig.site.name);

usePageSeo({
  title: siteName,
  description: siteConfig.seo.pages.home.description,
  keywords: siteConfig.seo.pages.home.keywords,
});
</script>

<template>
  <HomePage v-if="payload" :payload="payload" :reduced="reduced" />
</template>
