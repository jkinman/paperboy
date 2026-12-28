// The device entry point. Bring-up milestones replace this idle loop with the
// wake program (firmware/SPEC.md); for now it logs a line and idles so the
// prod build and the console setup can be verified.
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

namespace {
constexpr const char* TAG = "paperboy";
}

extern "C" void app_main(void) {
    ESP_LOGI(TAG, "paperboy firmware booted");
    ESP_LOGI(TAG, "server: %s", CONFIG_PAPERBOY_SERVER_URL);
    ESP_LOGI(TAG, "idling");

    while (true) {
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}
