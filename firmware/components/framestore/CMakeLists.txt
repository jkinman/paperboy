# A pure-logic component: no ESP-IDF includes, so the host test project builds
# it too (firmware/SPEC.md, Toolchain).
idf_component_register(
    SRCS "src/framestore.cpp"
    INCLUDE_DIRS "include"
)
