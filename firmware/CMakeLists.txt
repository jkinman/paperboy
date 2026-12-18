# ESP-IDF project (firmware/SPEC.md, Toolchain).
#
# Build the device with ESP-IDF 6.1.x:
#
#   idf.py set-target esp32s3
#   idf.py -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.defaults.prod" build
#
# See README.md for the dev variant and for the host test project.
cmake_minimum_required(VERSION 3.16)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(paperboy)
