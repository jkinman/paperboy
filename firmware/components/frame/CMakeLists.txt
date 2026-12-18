# A pure-logic component: no ESP-IDF includes, so the host test project builds
# it too (firmware/SPEC.md, Toolchain). puff.c is vendored (zlib-style licence);
# see README.md.
idf_component_register(
    SRCS "src/frame.cpp" "src/puff.c"
    INCLUDE_DIRS "include"
)
